package io.github.hyodotdev.crosstive.alarms

import android.content.Context
import android.net.Uri
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.URL
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** A sound of the app, copied so that it is there when the alarm rings. */
internal object AlarmSound {
    private const val TIMEOUT_MS = 30_000

    fun folder(context: Context) = File(context.filesDir, "crosstive-alarms")

    /** The name of the copy, or nothing without a sound. */
    suspend fun file(uri: String?): String {
        if (uri == null) return ""
        val context = Crosstive.applicationContext
        return withContext(Dispatchers.IO) {
            try {
                val sound = open(context, Crosstive.uri(uri, "raw"))?.use { it.readBytes() }
                if (sound == null || sound.isEmpty()) throw AlarmsError.SoundUnreadable()
                // The content names the copy, so a sound that changed is another file.
                val hash = MessageDigest.getInstance("SHA-256").digest(sound).take(8)
                val name = hash.joinToString("") { "%02x".format(it) }
                val file = File(folder(context).apply { mkdirs() }, name)
                if (!file.exists()) file.writeBytes(sound)
                name
            } catch (_: IOException) {
                throw AlarmsError.SoundUnreadable()
            } catch (_: SecurityException) {
                throw AlarmsError.SoundUnreadable()
            }
        }
    }

    /** Deletes the copies that none of [alarms] rings with. */
    fun deleteUnused(alarms: List<StoredAlarm>) {
        val used = alarms.map { it.sound }.toSet()
        folder(Crosstive.applicationContext).listFiles().orEmpty().filter { it.name !in used }.forEach(
            File::delete
        )
    }

    private fun open(context: Context, uri: Uri): InputStream? = when (uri.scheme) {
        // Also `http`, where a development build has its files.
        "http", "https" -> {
            val connection = URL(uri.toString()).openConnection()
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            connection.getInputStream()
        }

        else -> context.contentResolver.openInputStream(uri)
    }
}
