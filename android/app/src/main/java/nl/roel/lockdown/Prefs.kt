package nl.roel.lockdown

import android.content.Context

/** Server address, device token and the last health numbers, kept on the phone. */
object Prefs {
    const val DEFAULT_SERVER = "https://lockdown.eeuwen.com"

    private fun prefs(context: Context) = context.getSharedPreferences("lockdown", Context.MODE_PRIVATE)

    fun server(context: Context): String =
        prefs(context).getString("server", null)?.takeIf { it.isNotBlank() } ?: DEFAULT_SERVER

    fun token(context: Context): String? = prefs(context).getString("token", null)?.takeIf { it.isNotBlank() }

    fun save(context: Context, server: String, token: String) {
        prefs(context).edit()
            .putString("server", server.trim().trimEnd('/').ifBlank { DEFAULT_SERVER })
            .putString("token", token.trim())
            .apply()
    }

    /** Since when the phone is being used outside Lockdown, and for which lock (session id or "bedtime"). */
    fun setAway(context: Context, key: String, since: Long) {
        prefs(context).edit().putString("awayKey", key).putLong("awaySince", since).commit()
    }

    fun away(context: Context): Pair<String, Long>? {
        val p = prefs(context)
        val key = p.getString("awayKey", null) ?: return null
        return key to p.getLong("awaySince", 0)
    }

    fun clearAway(context: Context) {
        prefs(context).edit().remove("awayKey").remove("awaySince").commit()
    }

    fun lastHealth(context: Context): String? = prefs(context).getString("lastHealth", null)

    fun setLastHealth(context: Context, text: String) {
        prefs(context).edit().putString("lastHealth", text).apply()
    }
}
