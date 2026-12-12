package nl.roel.lockdown

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** After a restart or an update: start the live connection again. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        LockdownService.start(context)
        HealthSync.schedule(context)
    }
}
