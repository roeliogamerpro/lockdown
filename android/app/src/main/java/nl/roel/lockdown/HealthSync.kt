package nl.roel.lockdown

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import org.json.JSONArray
import org.json.JSONObject
import java.time.Duration
import java.time.LocalDate
import java.time.ZoneId
import java.util.concurrent.TimeUnit

/**
 * Reads what the band writes to Health Connect (through Mi Fitness) and sends it to Lockdown:
 * steps and calories per day, and the sleep of the night that ended that morning.
 */
object HealthSync {
    val PERMISSIONS = setOf(
        HealthPermission.getReadPermission(StepsRecord::class),
        HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class),
        HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class),
        HealthPermission.getReadPermission(SleepSessionRecord::class),
        HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND,
    )

    fun available(context: Context) = HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE

    /** Every 15 minutes in the background (the shortest Android allows), next to the service's own sync. */
    fun schedule(context: Context) {
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            "health-sync",
            ExistingPeriodicWorkPolicy.UPDATE,
            PeriodicWorkRequestBuilder<HealthWorker>(15, TimeUnit.MINUTES).build(),
        )
    }

    /** Returns a short summary for the app, or the error. */
    suspend fun sync(context: Context): String {
        if (!available(context)) return "Health Connect is niet beschikbaar"
        val client = HealthConnectClient.getOrCreate(context)
        val granted = client.permissionController.getGrantedPermissions()
        if (granted.none { it != HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND }) {
            return "Geef Lockdown toegang in Health Connect"
        }
        val zone = ZoneId.systemDefault()
        val today = LocalDate.now(zone)
        val days = JSONArray()
        val band = bandOrigin(client, granted, today.minusDays(3).atStartOfDay(zone).toInstant())
        // Only the band's own numbers for calories and sleep: the phone and other apps also write to Health
        // Connect, and adding those up counted sleep two or three times.
        val fromBand = band?.let { setOf(DataOrigin(it)) } ?: emptySet()
        var summary = ""
        for (i in 0..2) {
            val day = today.minusDays(i.toLong())
            val start = day.atStartOfDay(zone).toInstant()
            val end = day.plusDays(1).atStartOfDay(zone).toInstant()
            val range = TimeRangeFilter.between(start, end)
            val o = JSONObject().put("day", day.toString())

            if (HealthPermission.getReadPermission(StepsRecord::class) in granted) {
                val result = client.aggregate(AggregateRequest(setOf(StepsRecord.COUNT_TOTAL), range))
                result[StepsRecord.COUNT_TOTAL]?.let { o.put("steps", it) }
            }

            // Calories as the band shows them: what you burned by moving (Mi Fitness shows active calories).
            // Health Connect's "total" adds an estimate of your resting burn, which made it ~1,900 a day.
            var kcal: Double? = null
            if (HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class) in granted) {
                val result = client.aggregate(AggregateRequest(setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL), range, fromBand))
                kcal = result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories
            }
            if (kcal == null && band != null && HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class) in granted) {
                // No active calories: the band's own records added up, without Health Connect's resting estimate.
                val records = client.readRecords(ReadRecordsRequest(TotalCaloriesBurnedRecord::class, range, fromBand, pageSize = 1000)).records
                if (records.isNotEmpty()) kcal = records.sumOf { it.energy.inKilocalories }
            }
            if (kcal == null && HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class) in granted) {
                // Nothing from the band (yet) today: active calories from any app that recorded them.
                val result = client.aggregate(AggregateRequest(setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL), range))
                kcal = result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories?.takeIf { it > 0 }
            }
            // No number at all: send nothing, so the server keeps what it had instead of clearing it.
            kcal?.let { o.put("calories", it.toInt()) }

            if (HealthPermission.getReadPermission(SleepSessionRecord::class) in granted) {
                // Sleep sessions that ended on this day: the night before it.
                val sessions = client.readRecords(
                    ReadRecordsRequest(SleepSessionRecord::class, TimeRangeFilter.between(start.minus(Duration.ofHours(16)), end), fromBand),
                ).records.filter { !it.endTime.isBefore(start) && it.endTime.isBefore(end) }
                if (sessions.isNotEmpty()) {
                    o.put("sleepMinutes", mergedMinutes(sessions.map { it.startTime to it.endTime }))
                    o.put("sleepStart", sessions.minOf { it.startTime }.toString())
                    o.put("sleepEnd", sessions.maxOf { it.endTime }.toString())
                }
            }
            days.put(o)
            if (i == 0) {
                summary = listOfNotNull(
                    o.optLong("steps", -1).takeIf { it >= 0 }?.let { "$it stappen" },
                    o.optInt("calories", -1).takeIf { it >= 0 }?.let { "$it kcal" },
                    o.optInt("sleepMinutes", -1).takeIf { it >= 0 }?.let { "${it / 60}u ${it % 60}m slaap" },
                ).joinToString(" · ").ifBlank { "Nog geen gegevens van vandaag" }
            }
        }
        val error = Api.send(context, "/api/health", "POST", JSONObject().put("days", days))
        summary += "\nBron: " + (band ?: "alle apps (geen band gevonden)")
        val text = if (error == null) summary else "Versturen mislukt: $error"
        if (error == null) Prefs.setLastHealth(context, summary)
        return text
    }
}

/** Minutes covered by these time spans, overlapping parts counted once. */
private fun mergedMinutes(spans: List<Pair<java.time.Instant, java.time.Instant>>): Int {
    var total = 0L
    var currentStart: java.time.Instant? = null
    var currentEnd: java.time.Instant? = null
    for ((start, end) in spans.sortedBy { it.first }) {
        if (currentEnd == null || start.isAfter(currentEnd)) {
            if (currentStart != null && currentEnd != null) total += Duration.between(currentStart, currentEnd).toMinutes()
            currentStart = start
            currentEnd = end
        } else if (end.isAfter(currentEnd)) {
            currentEnd = end
        }
    }
    if (currentStart != null && currentEnd != null) total += Duration.between(currentStart, currentEnd).toMinutes()
    return total.toInt()
}

/**
 * The app the band writes through (Mi Fitness is com.xiaomi.wearable): found among the apps that wrote sleep or
 * calories lately. Null when there is none, then everything is used.
 */
private suspend fun bandOrigin(
    client: HealthConnectClient,
    granted: Set<String>,
    since: java.time.Instant,
): String? {
    val origins = mutableSetOf<String>()
    val range = TimeRangeFilter.after(since)
    if (HealthPermission.getReadPermission(SleepSessionRecord::class) in granted) {
        client.readRecords(ReadRecordsRequest(SleepSessionRecord::class, range)).records
            .forEach { origins += it.metadata.dataOrigin.packageName }
    }
    if (HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class) in granted) {
        client.readRecords(ReadRecordsRequest(TotalCaloriesBurnedRecord::class, range, pageSize = 200)).records
            .forEach { origins += it.metadata.dataOrigin.packageName }
    }
    return origins.firstOrNull { it == "com.xiaomi.wearable" }
        ?: origins.firstOrNull { "xiaomi" in it || "mi.health" in it || "wearable" in it || "huami" in it || "zepp" in it }
}

class HealthWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result =
        try {
            HealthSync.sync(applicationContext)
            Result.success()
        } catch (_: SecurityException) {
            Result.success() // no background access granted: the app syncs when it's opened instead
        } catch (_: Exception) {
            Result.retry()
        }
}
