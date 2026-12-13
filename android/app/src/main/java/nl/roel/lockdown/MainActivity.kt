package nl.roel.lockdown

import android.Manifest
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import android.annotation.SuppressLint
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.clickable
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.layout.width
import androidx.core.content.FileProvider
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

// The same neon light-blue on navy as the website.
private val Accent = Color(0xFF45E4FF)
private val AccentSoft = Color(0xFF8EF3FF)
private val Bad = Color(0xFFA98BFF)
private val Amber = Color(0xFFFBBF24)
private val Bg = Color(0xFF050B17)
private val Card = Color(0xFF0E192D)
private val Line = Color(0xFF2A3C58)
private val Muted = Color(0xFF7891B2)

private const val CLAUDE_PACKAGE = "com.anthropic.claude"

class MainActivity : ComponentActivity() {
    private var started = false
    /** Bumped on every resume, so permission states are read again after returning from Settings. */
    private val resumes = mutableIntStateOf(0)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        LockdownService.start(this)
        if (Prefs.token(this) != null) HealthSync.schedule(this)
        setContent {
            val colors = darkColorScheme(
                primary = Accent,
                onPrimary = Bg,
                secondaryContainer = Accent.copy(alpha = 0.18f),
                onSecondaryContainer = AccentSoft,
                background = Bg,
                surface = Card,
                onSurface = Color.White,
                onSurfaceVariant = Muted,
                outline = Line,
                error = Bad,
            )
            MaterialTheme(colorScheme = colors) {
                Box(Modifier.fillMaxSize().background(Bg).safeDrawingPadding()) {
                    var configured by remember { mutableStateOf(Prefs.token(this@MainActivity) != null) }
                    if (!configured) SetupScreen { configured = true; LockdownService.start(this@MainActivity); HealthSync.schedule(this@MainActivity) }
                    else MainScreen(resumes.intValue)
                }
            }
        }
    }

    // Lockdown counts as "in front" only when it is started and not in split screen.
    private fun updateVisible() {
        LockdownService.appVisible = started && !isInMultiWindowMode && !isInPictureInPictureMode
    }

    override fun onStart() {
        super.onStart()
        started = true
        updateVisible()
    }

    override fun onResume() {
        super.onResume()
        resumes.intValue++
        updateVisible()
    }

    override fun onStop() {
        started = false
        updateVisible()
        super.onStop()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        LockdownService.appFocused = hasFocus
    }

    override fun onMultiWindowModeChanged(isInMultiWindowMode: Boolean, newConfig: Configuration) {
        super.onMultiWindowModeChanged(isInMultiWindowMode, newConfig)
        updateVisible()
    }
}

@Composable
private fun SetupScreen(onSaved: () -> Unit) {
    val context = LocalContext.current
    var server by remember { mutableStateOf(Prefs.server(context)) }
    var token by remember { mutableStateOf("") }
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Text("Lockdown", fontSize = 32.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
        Text("Maak op de website onder Devices een apparaat van het type Phone en plak de token hier.", color = Muted)
        OutlinedTextField(server, { server = it }, label = { Text("Server") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(token, { token = it }, label = { Text("Token") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Button(
            onClick = { Prefs.save(context, server, token); onSaved() },
            enabled = token.isNotBlank(),
            modifier = Modifier.fillMaxWidth(),
        ) { Text("Opslaan") }
    }
}

@Composable
private fun MainScreen(resumes: Int) {
    val context = LocalContext.current
    val state by LockdownService.state.collectAsState()
    val connected by LockdownService.connected.collectAsState()
    val deadline by LockdownService.deadline.collectAsState()
    var now by remember { mutableLongStateOf(LockdownService.now()) }
    LaunchedEffect(Unit) {
        while (true) {
            now = LockdownService.now()
            delay(250)
        }
    }
    val scope = rememberCoroutineScope()
    var message by remember { mutableStateOf<String?>(null) }
    var claudeInApp by remember { mutableStateOf(false) }
    if (claudeInApp) {
        ClaudeScreen(state, now) { claudeInApp = false }
        return
    }
    fun call(path: String, method: String, body: JSONObject? = null) {
        scope.launch {
            message = withContext(Dispatchers.IO) { Api.send(context, path, method, body) }
        }
    }

    val pager = rememberPagerState(pageCount = { 3 })
    val current = state
    val reason = current?.let { lockReason(it, now) }

    // Three pages you swipe between, Clash Royale style: focus, sleep and your map, with tabs at the bottom.
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.padding(start = 20.dp, end = 20.dp, top = 16.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Text("Lockdown", fontSize = 26.sp, fontWeight = FontWeight.SemiBold, color = AccentSoft)
            Box(Modifier.size(9.dp).clip(CircleShape).background(if (connected) Accent else Line))
        }
        deadline?.let {
            Box(Modifier.padding(horizontal = 20.dp).fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(Bad).padding(16.dp)) {
                Text("Blijf in Lockdown: nog ${clock(it - now)}", color = Bg, fontWeight = FontWeight.SemiBold)
            }
        }
        HorizontalPager(state = pager, modifier = Modifier.weight(1f)) { page ->
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                when (page) {
                    0 -> {
                        when {
                            current == null -> Panel { Text(if (connected) "Laden…" else "Verbinden met Lockdown…", color = Muted) }
                            phoneBedtimeLocked(current.bedtime, now) -> BedtimePanel(current, now) {
                                call("/api/bedtime", "POST", JSONObject().put("action", "unlock"))
                            }
                            current.session != null && (current.session.pausedAt != null || now < current.session.endsAt) -> SessionPanel(
                                current,
                                now,
                                onClaude = { if (!openClaudeApp(context)) claudeInApp = true },
                                onBuyBreak = { call("/api/session/break", "POST") },
                                onPause = { paused -> call("/api/session/pause", "POST", JSONObject().put("paused", paused)) },
                            ) {
                                call("/api/session", "DELETE")
                            }
                            else -> StartPanel(current) { body -> call("/api/session", "POST", body) }
                        }
                        message?.let { Text(it, color = Bad) }
                        if (reason == null) {
                            HealthPanel(resumes)
                            PermissionsPanel(resumes)
                        }
                    }
                    1 -> {
                        SleepPage(current, now, onSleepNow = { call("/api/bedtime", "POST", JSONObject().put("action", "now")) }) {
                            call("/api/bedtime", "POST", JSONObject().put("action", "unlock"))
                        }
                        message?.let { Text(it, color = Bad) }
                    }
                    else -> MapPage(resumes, AccentSoft, Muted, Card)
                }
            }
        }
        Row(Modifier.fillMaxWidth().background(Card).padding(vertical = 6.dp)) {
            listOf("Focus", "Slaap", "Kaart").forEachIndexed { i, label ->
                val selected = pager.currentPage == i
                Column(
                    Modifier.weight(1f).clickable { scope.launch { pager.animateScrollToPage(i) } }.padding(vertical = 8.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(label, color = if (selected) AccentSoft else Muted, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal)
                    Box(Modifier.padding(top = 4.dp).width(28.dp).height(3.dp).clip(RoundedCornerShape(2.dp)).background(if (selected) Accent else Card))
                }
            }
        }
    }
}

/** Tonight's bedtime, and "going to bed now": the 15-minute sleep sequence right away. */
@Composable
private fun SleepPage(state: LiveState?, now: Long, onSleepNow: () -> Unit, onUnlock: () -> Unit) {
    val b = state?.bedtime
    if (b != null && phoneBedtimeLocked(b, now)) {
        BedtimePanel(state, now, onUnlock)
        return
    }
    Panel {
        Text("SLAPEN", color = Muted, fontSize = 13.sp, letterSpacing = 2.sp)
        when {
            b?.targetAt == null -> Text("Geen bedtijd vanavond.", color = Color.White, fontSize = 20.sp)
            b.status == "skipped" -> Text("Vanavond vrij.", color = Color.White, fontSize = 20.sp)
            else -> {
                Text("Bedtijd ${hhmm(b.targetAt)}", color = AccentSoft, fontSize = 34.sp, fontWeight = FontWeight.SemiBold)
                Text(
                    "Slaapmodus vanaf ${hhmm(b.lockAt ?: b.targetAt)}: je pc gaat op slot en de lamp dimt. " +
                        "5 minuten voor je bedtijd gaat je pc uit, om ${hhmm(b.targetAt)} gaan de stekker en de lamp uit " +
                        "en gaat je telefoon op slot." +
                        (b.unlockAt?.let { " Vrij om ${hhmm(it)}." } ?: ""),
                    color = Muted,
                )
            }
        }
        Button(
            onClick = onSleepNow,
            modifier = Modifier.fillMaxWidth().height(56.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Bg),
        ) { Text("Bedtime", fontSize = 17.sp, fontWeight = FontWeight.SemiBold) }
        Text("Start de slaapreeks van een kwartier nu: pc op slot en lamp dimt, pc uit na 10 minuten, licht, stroom en telefoon uit na 15.", color = Muted, fontSize = 13.sp)
    }
}

/** Opens the Claude app if it's installed (allowed during focus). False: not installed. */
private fun openClaudeApp(context: android.content.Context): Boolean {
    val intent = context.packageManager.getLaunchIntentForPackage(CLAUDE_PACKAGE) ?: return false
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    return true
}

/** claude.ai inside Lockdown, for when the Claude app isn't installed: you never leave the app. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun ClaudeScreen(state: LiveState?, now: Long, onBack: () -> Unit) {
    val context = LocalContext.current
    // Attaching a photo or file in claude.ai: a chooser with the camera next to your files.
    var pending by remember { mutableStateOf<ValueCallback<Array<Uri>>?>(null) }
    var photo by remember { mutableStateOf<Uri?>(null) }
    val chooser = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val picked = WebChromeClient.FileChooserParams.parseResult(result.resultCode, result.data)
        val answer = picked ?: if (result.resultCode == android.app.Activity.RESULT_OK) photo?.let { arrayOf(it) } else null
        pending?.onReceiveValue(answer)
        pending = null
    }
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().background(Card).padding(horizontal = 16.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            OutlinedButton(onClick = onBack) { Text("Terug naar de timer") }
            val session = state?.session
            if (session != null) {
                val phase = phaseAt(session, now)
                Text(clock(phase.endsAt - now), color = AccentSoft, fontFamily = FontFamily.Monospace, fontSize = 20.sp)
            }
        }
        AndroidView(
            factory = { ctx ->
                WebView(ctx).apply {
                    settings.javaScriptEnabled = true
                    settings.domStorageEnabled = true
                    webViewClient = WebViewClient()
                    webChromeClient = object : WebChromeClient() {
                        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                            pending?.onReceiveValue(null)
                            pending = callback
                            val dir = java.io.File(context.cacheDir, "shots").apply { mkdirs() }
                            val file = java.io.File(dir, "photo-${System.currentTimeMillis()}.jpg")
                            val uri = FileProvider.getUriForFile(context, "${context.packageName}.files", file)
                            photo = uri
                            val camera = Intent(android.provider.MediaStore.ACTION_IMAGE_CAPTURE)
                                .putExtra(android.provider.MediaStore.EXTRA_OUTPUT, uri)
                                .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            val intent = Intent.createChooser(params.createIntent(), "Foto of bestand")
                                .putExtra(Intent.EXTRA_INITIAL_INTENTS, arrayOf(camera))
                            return runCatching { chooser.launch(intent) }.isSuccess.also { if (!it) pending = null }
                        }
                    }
                    loadUrl("https://claude.ai/new")
                }
            },
            modifier = Modifier.fillMaxSize(),
        )
    }
}

@Composable
private fun Panel(content: @Composable () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(Card)
            .border(1.dp, Accent.copy(alpha = 0.15f), RoundedCornerShape(20.dp)).padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) { content() }
}

@Composable
private fun SessionPanel(
    state: LiveState,
    realNow: Long,
    onClaude: () -> Unit,
    onBuyBreak: () -> Unit,
    onPause: (Boolean) -> Unit,
    onGiveUp: () -> Unit,
) {
    val session = state.session ?: return
    val paused = session.pausedAt != null
    // Paused: the clock stands still (you stay in focus).
    val now = session.pausedAt?.let { minOf(realNow, it) } ?: realNow
    val phase = phaseAt(session, realNow)
    Panel {
        Text(
            when {
                paused -> "GEPAUZEERD · NOG STEEDS IN FOCUS"
                phase.isBreak && phase.bought -> "GEKOCHTE PAUZE"
                phase.isBreak -> "BERICHTENPAUZE"
                phase.rounds > 1 -> "FOCUS · RONDE ${phase.round}/${phase.rounds}"
                else -> "FOCUS"
            },
            color = if (phase.isBreak) Amber else Muted, fontSize = 13.sp, letterSpacing = 2.sp,
        )
        Text(clock(phase.endsAt - now), fontSize = 72.sp, fontFamily = FontFamily.Monospace, color = AccentSoft)
        if (session.task.isNotBlank()) Text(session.task, color = Color.White, fontSize = 18.sp)
        Text(
            if (phase.isBreak) "Je mag de app nu uit: berichten zijn toegestaan."
            else "Blijf in deze app of in Claude. Scherm uit mag; een andere app, split screen of een pop-upvenster niet.",
            color = Muted,
        )
        Button(
            onClick = onClaude,
            modifier = Modifier.fillMaxWidth().height(50.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Bg),
        ) { Text("Open Claude", fontSize = 16.sp, fontWeight = FontWeight.SemiBold) }
        if (!phase.isBreak || paused) {
            if (paused) {
                Button(
                    onClick = { onPause(false) },
                    modifier = Modifier.fillMaxWidth(),
                    colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Bg),
                ) { Text("Hervatten") }
            } else {
                OutlinedButton(onClick = { onPause(true) }, modifier = Modifier.fillMaxWidth()) { Text("Timer pauzeren") }
            }
        }
        if (!phase.isBreak && !paused) {
            OutlinedButton(onClick = onBuyBreak, modifier = Modifier.fillMaxWidth()) { Text("5 min pauze kopen · 3 edelstenen") }
        }
        if (session.pomodoro != null) Text("Sessie klaar over ${clock(session.endsAt - now)}", color = Muted, fontSize = 13.sp)
        HoldButton("Houd 3 s ingedrukt om op te geven", 3_000, onGiveUp)
    }
}

@Composable
private fun BedtimePanel(state: LiveState, now: Long, onUnlock: () -> Unit) {
    Panel {
        Text("BEDTIJD", color = Amber, fontSize = 13.sp, letterSpacing = 2.sp)
        Text("Tijd om te slapen", fontSize = 34.sp, color = Color.White, fontWeight = FontWeight.SemiBold)
        Text("Je telefoon is vrij om ${hhmm(state.bedtime.unlockAt)}. Scherm uit en wegleggen.", color = Muted)
        Text(java.text.SimpleDateFormat("HH:mm", java.util.Locale.getDefault()).format(java.util.Date(now)), color = Muted, fontFamily = FontFamily.Monospace)
        HoldButton("Houd 5 s ingedrukt om toch te ontgrendelen (telt als gemist)", 5_000, onUnlock)
    }
}

@Composable
private fun StartPanel(state: LiveState, onStart: (JSONObject) -> Unit) {
    var mode by remember { mutableStateOf("desk") }
    var pomodoro by remember { mutableStateOf(true) }
    var work by remember { mutableIntStateOf(30) }
    var pause by remember { mutableIntStateOf(5) }
    var rounds by remember { mutableIntStateOf(2) }
    var minutes by remember { mutableIntStateOf(45) }
    var task by remember { mutableStateOf("") }
    var sites by remember { mutableStateOf("") }
    Panel {
        Text("Nieuwe sessie", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(mode == "desk", { mode = "desk" }, label = { Text("Aan mijn bureau") }, colors = chipColors())
            FilterChip(mode == "pc", { mode = "pc" }, label = { Text("Op mijn pc") }, colors = chipColors())
        }
        OutlinedTextField(task, { task = it }, label = { Text("Waar werk je aan? (mag leeg)") }, singleLine = true,
            modifier = Modifier.fillMaxWidth(), colors = fieldColors())
        if (mode == "pc") {
            OutlinedTextField(sites, { sites = it }, label = { Text("Sites (bv. wiskundeacademie.nl)") },
                modifier = Modifier.fillMaxWidth(), colors = fieldColors())
        }
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
            Column(Modifier.weight(1f)) {
                Text("Pomodoro", color = Color.White)
                Text("Focus met berichtenpauzes ertussen", color = Muted, fontSize = 13.sp)
            }
            Switch(pomodoro, { pomodoro = it }, colors = SwitchDefaults.colors(checkedTrackColor = Accent.copy(alpha = 0.4f), checkedThumbColor = AccentSoft))
        }
        if (pomodoro) {
            Stepper("Focus per ronde", work, "min", 5, 120, 5) { work = it }
            Stepper("Berichtenpauze", pause, "min", 1, 30, 1) { pause = it }
            Stepper("Rondes", rounds, "×", 1, 12, 1) { rounds = it }
            Text("Totaal ${work * rounds + pause * (rounds - 1)} min, waarvan ${work * rounds} min focus", color = Muted, fontSize = 13.sp)
        } else {
            Stepper("Duur", minutes, "min", 5, 240, 5) { minutes = it }
        }
        Button(
            onClick = {
                val body = JSONObject()
                    .put("mode", mode)
                    .put("task", task)
                    .put("allowedSites", if (mode == "pc") sites else "")
                if (pomodoro) body.put("minutes", work).put("pomodoro", JSONObject().put("workMinutes", work).put("breakMinutes", pause).put("rounds", rounds))
                else body.put("minutes", minutes)
                onStart(body)
            },
            enabled = mode == "desk" || sites.isNotBlank(),
            modifier = Modifier.fillMaxWidth().height(52.dp),
            colors = ButtonDefaults.buttonColors(containerColor = Accent, contentColor = Bg),
        ) { Text("Lock down", fontSize = 17.sp, fontWeight = FontWeight.SemiBold) }
        val b = state.bedtime
        if (b.targetAt != null && b.status == "scheduled") {
            Text(
                if (b.phase == "warning") "Bedtijd om ${hhmm(b.targetAt)}: rond af." else "Bedtijd vanavond: ${hhmm(b.targetAt)}",
                color = if (b.phase == "warning") Amber else Muted,
            )
        }
    }
}

/** A number with − and + buttons. */
@Composable
private fun Stepper(label: String, value: Int, unit: String, min: Int, max: Int, step: Int, onChange: (Int) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, color = Color.White, modifier = Modifier.weight(1f))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            OutlinedButton(onClick = { onChange((value - step).coerceAtLeast(min)) }, enabled = value > min) { Text("−") }
            Text("$value $unit", color = AccentSoft, fontFamily = FontFamily.Monospace, fontSize = 17.sp,
                modifier = Modifier.padding(horizontal = 2.dp))
            OutlinedButton(onClick = { onChange((value + step).coerceAtMost(max)) }, enabled = value < max) { Text("+") }
        }
    }
}

@Composable
private fun chipColors() = FilterChipDefaults.filterChipColors(
    selectedContainerColor = Accent.copy(alpha = 0.18f),
    selectedLabelColor = AccentSoft,
    labelColor = Muted,
)

@Composable
private fun fieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = Accent,
    unfocusedBorderColor = Line,
    focusedLabelColor = AccentSoft,
    cursorColor = Accent,
)

@Composable
private fun HealthPanel(resumes: Int) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var text by remember { mutableStateOf(Prefs.lastHealth(context) ?: "Nog niet gesynchroniseerd") }
    var busy by remember { mutableStateOf(false) }
    fun sync() {
        busy = true
        scope.launch {
            text = withContext(Dispatchers.IO) {
                try {
                    HealthSync.sync(context)
                } catch (error: Exception) {
                    "Mislukt: ${error.message}"
                }
            }
            busy = false
        }
    }
    // Every time the app comes to the front; the service and a background job also sync every 15 minutes.
    LaunchedEffect(resumes) { if (HealthSync.available(context)) sync() }
    Panel {
        Text("Band (Health Connect)", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
        Text(text, color = Muted)
        OutlinedButton(onClick = { sync() }, enabled = !busy) { Text(if (busy) "Bezig…" else "Nu synchroniseren") }
    }
}

/** What still has to be allowed for the app to work fully. */
@Composable
private fun PermissionsPanel(resumes: Int) {
    val context = LocalContext.current
    val notifications = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {}
    val health = rememberLauncherForActivityResult(PermissionController.createRequestPermissionResultContract()) {}
    var healthGranted by remember { mutableStateOf<Set<String>>(emptySet()) }
    LaunchedEffect(resumes) {
        if (HealthSync.available(context)) {
            healthGranted = runCatching { HealthConnectClient.getOrCreate(context).permissionController.getGrantedPermissions() }
                .getOrDefault(emptySet())
        }
    }
    val power = context.getSystemService(PowerManager::class.java)
    val items = buildList<Pair<String, () -> Unit>> {
        if (Build.VERSION.SDK_INT >= 33 &&
            context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) add("Meldingen" to { notifications.launch(Manifest.permission.POST_NOTIFICATIONS) })
        if (!Settings.canDrawOverlays(context)) add("Weergeven via andere apps (om vanzelf terug te komen)" to {
            context.startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}")))
        })
        if (!power.isIgnoringBatteryOptimizations(context.packageName)) add("Batterij: onbeperkt (anders sluit Android de verbinding)" to {
            context.startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${context.packageName}")))
        })
        if (Build.VERSION.SDK_INT >= 34 && !context.getSystemService(NotificationManager::class.java).canUseFullScreenIntent()) {
            add("Meldingen op volledig scherm" to {
                context.startActivity(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT, Uri.parse("package:${context.packageName}")))
            })
        }
        if (WindowWatcher.instance == null) {
            add("Toegankelijkheid: zwevende pop-upvensters herkennen" to {
                context.startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            })
            add("Lukt toegankelijkheid niet? App-info → ⋮ → Beperkte instellingen toestaan" to {
                context.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
            })
        }
        if (HealthSync.available(context) && !healthGranted.containsAll(HealthSync.PERMISSIONS)) {
            add("Health Connect: slaap, stappen en calorieën" to { health.launch(HealthSync.PERMISSIONS) })
        }
    }
    if (resumes < 0 || items.isEmpty()) return
    Panel {
        Text("Nog toestaan", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
        items.forEach { (label, action) ->
            OutlinedButton(onClick = action, modifier = Modifier.fillMaxWidth()) { Text(label, textAlign = TextAlign.Start) }
        }
    }
}

/** A button you hold down, so giving up is never a misclick. */
@Composable
private fun HoldButton(text: String, ms: Long, onDone: () -> Unit) {
    var progress by remember { mutableFloatStateOf(0f) }
    val scope = rememberCoroutineScope()
    Box(
        Modifier.fillMaxWidth().height(56.dp).clip(RoundedCornerShape(16.dp)).background(Line)
            .pointerInput(Unit) {
                detectTapGestures(onPress = {
                    val job = scope.launch {
                        val start = System.currentTimeMillis()
                        while (true) {
                            progress = ((System.currentTimeMillis() - start) / ms.toFloat()).coerceAtMost(1f)
                            if (progress >= 1f) {
                                onDone()
                                break
                            }
                            delay(16)
                        }
                    }
                    tryAwaitRelease()
                    job.cancel()
                    progress = 0f
                })
            },
    ) {
        Box(Modifier.fillMaxHeight().fillMaxWidth(progress).background(Accent.copy(alpha = 0.35f)))
        Text(text, Modifier.align(Alignment.Center).padding(horizontal = 12.dp), color = Color.White, textAlign = TextAlign.Center)
    }
}
