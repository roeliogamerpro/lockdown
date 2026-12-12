package nl.roel.lockdown

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.TotalCaloriesBurnedRecord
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

    /** Every hour in the background. */
    fun schedule(context: Context) {
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            "health-sync",
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<HealthWorker>(1, TimeUnit.HOURS).build(),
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

            var kcal: Double? = null
            if (HealthPermission.getReadPermission(TotalCaloriesBurnedRecord::class) in granted) {
                val result = client.aggregate(AggregateRequest(setOf(TotalCaloriesBurnedRecord.ENERGY_TOTAL), range))
                kcal = result[TotalCaloriesBurnedRecord.ENERGY_TOTAL]?.inKilocalories
            }
            if (kcal == null && HealthPermission.getReadPermission(ActiveCaloriesBurnedRecord::class) in granted) {
                val result = client.aggregate(AggregateRequest(setOf(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL), range))
                kcal = result[ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL]?.inKilocalories
            }
            kcal?.let { o.put("calories", it.toInt()) }

            if (HealthPermission.getReadPermission(SleepSessionRecord::class) in granted) {
                // Sleep sessions that ended on this day: the night before it.
                val sessions = client.readRecords(
                    ReadRecordsRequest(SleepSessionRecord::class, TimeRangeFilter.between(start.minus(Duration.ofHours(16)), end)),
                ).records.filter { !it.endTime.isBefore(start) && it.endTime.isBefore(end) }
                if (sessions.isNotEmpty()) {
                    o.put("sleepMinutes", sessions.sumOf { Duration.between(it.startTime, it.endTime).toMinutes() }.toInt())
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
        val text = if (error == null) summary else "Versturen mislukt: $error"
        if (error == null) Prefs.setLastHealth(context, summary)
        return text
    }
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
