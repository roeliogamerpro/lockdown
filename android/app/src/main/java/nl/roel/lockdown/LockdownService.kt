package nl.roel.lockdown

import android.app.AlarmManager
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import org.json.JSONObject

/**
 * Always running while the app is set up: keeps the live connection to Lockdown open and enforces the rule
 * "during focus (and the bedtime lock), the phone stays in Lockdown".
 *
 * Using the phone means: screen on and unlocked. When that happens outside Lockdown, the app comes back to the front
 * (with "Display over other apps"), a notification warns, and after GRACE_MS the session counts as given up
 * (left_app), or the night as unlocked. A locked screen, a phone call and the message break don't count.
 */
class LockdownService : Service() {

    companion object {
        const val GRACE_MS = 10_000L
        private const val CHANNEL_STATUS = "status"
        private const val CHANNEL_ALERT = "alert"
        private const val ID_STATUS = 1
        private const val ID_ALERT = 2

        val state = MutableStateFlow<LiveState?>(null)
        val connected = MutableStateFlow(false)
        /** Server clock minus this phone's clock. */
        @Volatile var offset = 0L
        /** Set by MainActivity: Lockdown is on screen, full screen (not split screen). */
        @Volatile var appVisible = false
        /** Set by MainActivity: Lockdown has the input focus (lost to a pop-up window, the notification shade, …). */
        @Volatile var appFocused = false
        /** When the phone has to be back in Lockdown, or null. Shown in the app as a countdown. */
        val deadline = MutableStateFlow<Long?>(null)

        fun start(context: Context) {
            if (Prefs.token(context) == null) return
            ContextCompat.startForegroundService(context, Intent(context, LockdownService::class.java))
        }

        fun now() = System.currentTimeMillis() + offset
    }

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var awaySince: Long? = null
    private var lastPulledBack = 0L
    private var lastStatusKey = ""
    /** The first state after this service started: the moment to check how the previous run ended. */
    private var firstState = true

    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            // Unlocked during a session: straight back to Lockdown.
            val current = state.value ?: return
            val reason = lockReason(current, now())
            val inClaude = reason == "focus" && WindowWatcher.claudeVisible && !WindowWatcher.otherAppVisible
            if (reason != null && !inClaude && (!appVisible || WindowWatcher.otherAppVisible)) bringToFront()
        }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL_STATUS, "Status", NotificationManager.IMPORTANCE_LOW))
        manager.createNotificationChannel(NotificationChannel(CHANNEL_ALERT, "Waarschuwingen", NotificationManager.IMPORTANCE_HIGH))
        val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
        ServiceCompat.startForeground(this, ID_STATUS, statusNotification("Verbinden…", null), type)
        ContextCompat.registerReceiver(
            this,
            screenReceiver,
            IntentFilter(Intent.ACTION_USER_PRESENT),
            ContextCompat.RECEIVER_EXPORTED, // USER_PRESENT is a protected broadcast: only the system sends it
        )
        scope.launch { streamLoop() }
        scope.launch { watchLoop() }
        scope.launch { healthLoop() }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int = START_STICKY

    /**
     * Lockdown swiped away from the recent apps. During focus that is quitting: the session is given up right away
     * (or tonight counts as missed), before Android can stop the process. The service is also restarted, in case
     * the phone kills it along with the app.
     */
    override fun onTaskRemoved(rootIntent: Intent?) {
        val current = state.value
        val reason = current?.let { lockReason(it, now()) }
        // Only focus can be lost by leaving; at bedtime the app just comes back.
        if (reason == "focus") {
            val worker = Thread { fail(reason, swiped = true) }
            worker.start()
            worker.join(4_000)
        }
        scheduleRestart()
        super.onTaskRemoved(rootIntent)
    }

    private fun scheduleRestart() {
        val intent = PendingIntent.getForegroundService(
            this, 1, Intent(this, LockdownService::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
        runCatching {
            getSystemService(AlarmManager::class.java).set(AlarmManager.ELAPSED_REALTIME, android.os.SystemClock.elapsedRealtime() + 3_000, intent)
        }
    }

    override fun onDestroy() {
        unregisterReceiver(screenReceiver)
        scope.cancel()
        super.onDestroy()
    }

    /** Server-Sent Events from /api/stream; reconnects by itself. */
    private suspend fun streamLoop() {
        var backoff = 1_000L
        while (scope.isActive) {
            try {
                val connection = Api.open(this, "/api/stream")
                connection.setRequestProperty("Accept", "text/event-stream")
                connection.readTimeout = 45_000 // heartbeat every 15 s
                if (connection.responseCode == 401) {
                    connected.value = false
                    updateStatus(force = true, text = "Token onbekend: zet hem opnieuw in de app")
                    delay(60_000)
                    continue
                }
                connection.inputStream.bufferedReader().use { reader ->
                    connected.value = true
                    backoff = 1_000L
                    var event = "message"
                    val data = StringBuilder()
                    while (scope.isActive) {
                        val line = reader.readLine() ?: break
                        when {
                            line.isEmpty() -> {
                                if (event == "state" && data.isNotEmpty()) {
                                    val parsed = parseState(data.toString())
                                    offset = parsed.serverTime - System.currentTimeMillis()
                                    state.value = parsed
                                    if (firstState) {
                                        firstState = false
                                        checkDiedWhileAway(parsed)
                                    }
                                    updateStatus(force = true)
                                }
                                event = "message"
                                data.clear()
                            }
                            line.startsWith(":") -> Unit
                            line.startsWith("event:") -> event = line.substring(6).trim()
                            line.startsWith("data:") -> {
                                if (data.isNotEmpty()) data.append('\n')
                                data.append(line.substring(5).trimStart())
                            }
                        }
                    }
                }
            } catch (_: Exception) {
                // Offline or server restarted: try again.
            }
            connected.value = false
            delay(backoff)
            backoff = minOf(backoff * 2, 30_000L)
        }
    }

    /** Sends the band's numbers every 15 minutes, while the app is closed too. */
    private suspend fun healthLoop() {
        delay(20_000)
        while (scope.isActive) {
            runCatching { HealthSync.sync(this) }
            delay(15 * 60_000L)
        }
    }

    /** Every second: is the phone being used outside Lockdown while it shouldn't be? */
    private suspend fun watchLoop() {
        val power = getSystemService(PowerManager::class.java)
        val keyguard = getSystemService(KeyguardManager::class.java)
        val audio = getSystemService(AudioManager::class.java)
        while (scope.isActive) {
            delay(1_000)
            val current = state.value ?: continue
            val now = now()
            val reason = lockReason(current, now)
            val inCall = audio.mode == AudioManager.MODE_IN_CALL || audio.mode == AudioManager.MODE_IN_COMMUNICATION
            val using = power.isInteractive && !keyguard.isKeyguardLocked
            WindowWatcher.refresh()
            // Away: not on screen, another app's window over it (pop-up view), or something else has the focus.
            // During focus the Claude app is allowed (on its own or next to Lockdown), as long as nothing else shows.
            val inClaude = reason == "focus" && WindowWatcher.claudeVisible && !WindowWatcher.otherAppVisible
            val away = (!appVisible || !appFocused || WindowWatcher.otherAppVisible) && !inClaude
            if (reason == "bedtime") {
                // No countdown at bedtime: the night is never lost by leaving the app, Lockdown just comes back.
                if (using && away && !inCall && now - lastPulledBack > 3_000) {
                    lastPulledBack = now
                    bringToFront()
                }
                if (awaySince != null) {
                    awaySince = null
                    deadline.value = null
                    Prefs.clearAway(this)
                    cancelAlert()
                }
                updateStatus()
                continue
            }
            if (reason != null && using && away && !inCall) {
                val since = awaySince ?: now.also {
                    awaySince = it
                    Prefs.setAway(this, if (reason == "focus") current.session?.id ?: "focus" else "bedtime", it)
                    deadline.value = it + GRACE_MS
                    bringToFront()
                    alert(
                        if (reason == "focus") "Terug naar Lockdown" else "Het is bedtijd",
                        if (reason == "focus") "Binnen 10 seconden, anders is je sessie verloren." else "Binnen 10 seconden, anders telt vannacht als gemist.",
                        fullScreen = true,
                    )
                }
                if (now - since >= GRACE_MS) {
                    fail(reason)
                    awaySince = null
                    deadline.value = null
                    Prefs.clearAway(this)
                }
            } else if (awaySince != null) {
                awaySince = null
                deadline.value = null
                Prefs.clearAway(this)
                cancelAlert()
            }
            updateStatus()
        }
    }

    /**
     * The app was stopped (swiped away, killed) while the phone was being used outside Lockdown during a lock that
     * is still running: that counts as leaving, so the countdown can't be escaped by killing the app.
     */
    private fun checkDiedWhileAway(current: LiveState) {
        val (key, _) = Prefs.away(this) ?: return
        Prefs.clearAway(this)
        val reason = lockReason(current, now()) ?: return
        if (reason == "focus" && current.session?.id == key) fail(reason)
    }

    private fun fail(reason: String, swiped: Boolean = false) {
        Prefs.clearAway(this)
        if (reason == "focus") {
            val error = Api.send(this, "/api/session?reason=left_app", "DELETE")
            alert(
                "Sessie verloren",
                when {
                    error != null -> "Kon de server niet bereiken: $error"
                    swiped -> "Je sloot Lockdown af tijdens je focus."
                    else -> "Je verliet Lockdown tijdens je focus."
                },
            )
        } else {
            Api.send(this, "/api/bedtime", "POST", JSONObject().put("action", "unlock"))
            alert("Bedtijd gemist", "Je gebruikte je telefoon tijdens de bedtijd.")
        }
    }

    private fun mainIntent(): PendingIntent = PendingIntent.getActivity(
        this, 0,
        Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    /** With "Display over other apps" allowed, Android lets the service bring Lockdown to the front. */
    private fun bringToFront() {
        if (!Settings.canDrawOverlays(this)) return
        runCatching {
            startActivity(
                Intent(this, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT),
            )
        }
    }

    private fun alert(title: String, text: String, fullScreen: Boolean = false) {
        val builder = NotificationCompat.Builder(this, CHANNEL_ALERT)
            .setSmallIcon(R.drawable.ic_lock)
            .setContentTitle(title)
            .setContentText(text)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setContentIntent(mainIntent())
        if (fullScreen) builder.setFullScreenIntent(mainIntent(), true)
        runCatching { getSystemService(NotificationManager::class.java).notify(ID_ALERT, builder.build()) }
    }

    private fun cancelAlert() {
        getSystemService(NotificationManager::class.java).cancel(ID_ALERT)
    }

    private fun statusNotification(text: String, countdownTo: Long?): Notification {
        val builder = NotificationCompat.Builder(this, CHANNEL_STATUS)
            .setSmallIcon(R.drawable.ic_lock)
            .setContentTitle("Lockdown")
            .setContentText(text)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setContentIntent(mainIntent())
        if (countdownTo != null) {
            // The countdown runs by itself in the notification; no need to update it every second.
            builder.setUsesChronometer(true).setChronometerCountDown(true)
                .setWhen(countdownTo - offset).setShowWhen(true)
        }
        return builder.build()
    }

    /** The ongoing notification: what's running and until when. Only rebuilt when that changes. */
    private fun updateStatus(force: Boolean = false, text: String? = null) {
        val current = state.value
        val now = now()
        val (line, until) = when {
            text != null -> text to null
            current == null -> (if (connected.value) "Verbonden" else "Verbinden…") to null
            phoneBedtimeLocked(current.bedtime, now) -> "Bedtijd" to current.bedtime.unlockAt
            current.bedtime.phase == "locked" && current.bedtime.status == "scheduled" ->
                "Slaapmodus · telefoon op slot om ${hhmm(current.bedtime.targetAt)}" to current.bedtime.targetAt
            current.session != null && current.session.pausedAt != null -> "Gepauzeerd · nog steeds in focus" to null
            current.session != null && now < current.session.endsAt -> {
                val phase = phaseAt(current.session, now)
                (if (phase.isBreak) "Berichtenpauze" else if (phase.rounds > 1) "Focus · ronde ${phase.round}/${phase.rounds}" else "Focus") to phase.endsAt
            }
            current.bedtime.phase == "warning" -> "Slaapmodus om ${hhmm(current.bedtime.lockAt ?: current.bedtime.targetAt)}" to (current.bedtime.lockAt ?: current.bedtime.targetAt)
            else -> (if (connected.value) "Klaar voor een sessie" else "Verbinden…") to null
        }
        val key = "$line|$until"
        if (!force && key == lastStatusKey) return
        lastStatusKey = key
        runCatching { getSystemService(NotificationManager::class.java).notify(ID_STATUS, statusNotification(line, until)) }
    }
}

fun hhmm(ms: Long?): String =
    if (ms == null) "–" else java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault()).format(java.util.Date(ms))
