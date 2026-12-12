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

    fun lastHealth(context: Context): String? = prefs(context).getString("lastHealth", null)

    fun setLastHealth(context: Context, text: String) {
        prefs(context).edit().putString("lastHealth", text).apply()
    }
}
