package nl.roel.lockdown

import android.content.Context
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** Small HTTP helpers with the device token. Call from a background thread. */
object Api {
    // Cloudflare refuses some default user agents, so the app sends its own.
    const val USER_AGENT = "LockdownPhone/1.0"

    fun open(context: Context, path: String, method: String = "GET"): HttpURLConnection {
        val connection = URL(Prefs.server(context) + path).openConnection() as HttpURLConnection
        connection.requestMethod = method
        connection.setRequestProperty("Authorization", "Bearer ${Prefs.token(context)}")
        connection.setRequestProperty("User-Agent", USER_AGENT)
        connection.connectTimeout = 10_000
        connection.readTimeout = 20_000
        return connection
    }

    /** GET: the body, or null when it failed. */
    fun get(context: Context, path: String): String? {
        val connection = open(context, path)
        return try {
            if (connection.responseCode in 200..299) connection.inputStream.bufferedReader().readText() else null
        } catch (error: Exception) {
            null
        } finally {
            connection.disconnect()
        }
    }

    /** Returns null when it worked, otherwise the error to show. */
    fun send(context: Context, path: String, method: String, body: JSONObject? = null): String? {
        val connection = open(context, path, method)
        return try {
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val code = connection.responseCode
            if (code in 200..299) null
            else {
                val text = connection.errorStream?.bufferedReader()?.readText().orEmpty()
                runCatching { JSONObject(text).optString("error") }.getOrNull()?.takeIf { it.isNotBlank() } ?: "HTTP $code"
            }
        } catch (error: Exception) {
            error.message ?: error.javaClass.simpleName
        } finally {
            connection.disconnect()
        }
    }
}
