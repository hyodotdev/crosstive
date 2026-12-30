package io.github.hyodotdev.crosstive.notifications

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONException
import org.json.JSONObject

/**
 * Shows, schedules, and remembers notifications. The module and [NotificationReceiver] share
 * it, because an alarm or a reboot runs the receiver without the module.
 */
internal object Notifier {
    const val DEFAULT_CHANNEL = "default"

    /** Prefix of the extras of the intent a tap opens. */
    const val EXTRA = "crosstive.notification."
    const val ACTION_FIRE = "io.github.hyodotdev.crosstive.notifications.FIRE"
    const val ASKED = "asked"
    private const val SCHEME = "crosstive-notification"
    private const val SCHEDULED = "scheduled"
    private const val BADGE = "badge"
    private const val IMPORTANCE = "importance."

    /** Wider pictures are scaled down, so the notification stays under Binder's size limit. */
    private const val PICTURE_WIDTH = 1024

    /** A picture that does not load in this time fails, so a notification is never stuck on it. */
    private const val PICTURE_TIMEOUT_MS = 15_000L

    /** An alarm's receiver has about 10 seconds; a picture slower than this is left out. */
    private const val ALARM_PICTURE_TIMEOUT_MS = 5_000L

    /** Ids of scheduled notifications being posted, guarded by this object's lock. */
    private val firing = mutableSetOf<String>()

    @Volatile
    var presentation = ForegroundPresentation(banner = true, sound = true, badge = true)

    val arrivals = Broadcast<Notification>()

    fun preferences(context: Context): SharedPreferences =
        context.getSharedPreferences("crosstive.notifications", Context.MODE_PRIVATE)

    fun allowed(context: Context): Boolean = NotificationManagerCompat.from(context).areNotificationsEnabled()

    fun badge(context: Context): Int = preferences(context).getInt(BADGE, 0)

    fun setBadge(context: Context, count: Int) = preferences(context).edit().putInt(BADGE, count).apply()

    /** Android 7 has no channels, so each notification brings what [NotificationChannel] says. */
    fun keepImportance(context: Context, channel: String, importance: Int) =
        preferences(context).edit().putInt(IMPORTANCE + channel, importance).apply()

    /** Throws when the notification cannot show: no permission, or no such channel. */
    fun check(context: Context, content: NotificationContent): String {
        if (!allowed(context)) throw NotificationsError.PermissionDenied()
        val id = content.channelIdAndroid ?: DEFAULT_CHANNEL
        val manager = NotificationManagerCompat.from(context)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
            manager.getNotificationChannelCompat(id) != null
        ) {
            return id
        }
        if (id != DEFAULT_CHANNEL) {
            throw NotificationsError.NotFound()
        }
        manager.createNotificationChannel(
            NotificationChannelCompat.Builder(id, NotificationManagerCompat.IMPORTANCE_DEFAULT)
                .setName("General")
                .build()
        )
        return id
    }

    /** Reads what a notification needs, and returns what shows it. */
    suspend fun prepare(
        context: Context,
        id: String,
        content: NotificationContent,
        pictureTimeoutMs: Long = PICTURE_TIMEOUT_MS
    ): () -> Unit {
        val channel = check(context, content)
        val picture = content.imageUri?.let { picture(it, pictureTimeoutMs) }
        return { post(context, id, content, channel, picture) }
    }

    // `check` confirmed the app may post.
    @SuppressLint("MissingPermission")
    private fun post(
        context: Context,
        id: String,
        content: NotificationContent,
        channel: String,
        picture: Bitmap?
    ) {
        val inFront = Crosstive.currentActivity != null
        val shown = presentation
        if (!inFront || shown.badge != false) content.badge?.let { setBadge(context, it.toInt()) }
        if (inFront) {
            arrivals.send(
                Notification(id, content.title, content.subtitle, content.body, content.data.orEmpty(), false)
            )
            if (shown.banner == false) return
        }
        val builder = NotificationCompat.Builder(context, channel)
            .setSmallIcon(Crosstive.notificationIcon)
            .setContentTitle(content.title)
            .setContentText(content.body)
            .setSubText(content.subtitle)
            .setGroup(content.group)
            .setAutoCancel(true)
            .setContentIntent(tap(context, id, content))
            .setSilent(content.sound == false || (inFront && shown.sound == false))
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            val normal = NotificationManagerCompat.IMPORTANCE_DEFAULT
            val importance = preferences(context).getInt(IMPORTANCE + channel, normal)
            // The priorities are the importances, counted from the normal one.
            builder.setPriority(importance - normal)
            if (importance >= normal) builder.setDefaults(NotificationCompat.DEFAULT_SOUND)
        }
        val badge = badge(context)
        if (badge > 0 && (!inFront || shown.badge != false)) builder.setNumber(badge)
        if (picture != null) {
            builder.setLargeIcon(picture).setStyle(NotificationCompat.BigPictureStyle().bigPicture(picture))
        }
        try {
            NotificationManagerCompat.from(context).notify(id, 0, builder.build())
        } catch (error: SecurityException) {
            throw NotificationsError.PermissionDenied()
        }
    }

    /**
     * Posts a scheduled notification whose time came, without the picture if it is gone or slow,
     * and only then forgets it, so a process that ends first leaves it to [restore].
     */
    suspend fun fire(context: Context, id: String) {
        val record =
            synchronized(this) {
                val record = scheduled(context).optJSONObject(id)?.toString()
                // A restore and the alarm can fire the same id at once; it posts once.
                if (record == null || !firing.add(id)) return
                record
            }
        try {
            val content = content(JSONObject(record))
            val post = try {
                prepare(context, id, content, ALARM_PICTURE_TIMEOUT_MS)
            } catch (error: NotificationsError.Unreadable) {
                prepare(context, id, content.copy(imageUri = null))
            }
            // The app may have cancelled or replaced it meanwhile.
            synchronized(this) {
                if (scheduled(context).optJSONObject(id)?.toString() == record) {
                    post()
                    // Before JavaScript, which hears of it now, asks what is still scheduled.
                    take(context, id)
                }
            }
        } catch (error: NotificationsError) {
            Log.w("Crosstive", "A scheduled notification could not show", error)
        } finally {
            synchronized(this) {
                firing.remove(id)
                val kept = scheduled(context).optJSONObject(id)
                if (kept?.toString() == record) {
                    take(context, id)
                } else if (kept != null && kept.getLong("atMs") <= System.currentTimeMillis()) {
                    // A `schedule` of the same id while this posted fell due, and its alarm was skipped.
                    arm(context, id, kept.getLong("atMs"))
                }
            }
        }
    }

    fun schedule(context: Context, id: String, content: NotificationContent, at: Long) {
        synchronized(this) {
            val before = preferences(context).getString(SCHEDULED, null)
            val all = scheduled(context)
            all.put(id, record(content, at))
            preferences(context).edit().putString(SCHEDULED, all.toString()).apply()
            if (!arm(context, id, at)) {
                preferences(context).edit().putString(SCHEDULED, before).apply()
                throw NotificationsError.Failed("Android takes no more alarms of this app.")
            }
        }
    }

    fun scheduledIds(context: Context): List<String> =
        synchronized(this) { scheduled(context).keys().asSequence().toList() }

    fun unschedule(context: Context, id: String) {
        take(context, id) ?: return
        alarms(context).cancel(alarm(context, id))
    }

    fun unscheduleAll(context: Context) = scheduledIds(context).forEach { unschedule(context, it) }

    /** Sets the alarms again after a reboot, an update, or a force stop, which clear them. */
    suspend fun restore(context: Context) {
        val now = System.currentTimeMillis()
        // In one step, or it would give one that is scheduled anew its old time back.
        val due = synchronized(this) {
            val all = scheduled(context)
            all.keys().asSequence().toList().filter { id ->
                val at = all.getJSONObject(id).getLong("atMs")
                if (at > now) arm(context, id, at)
                at <= now
            }
        }
        // Together, so the receiver's time covers every notification that is due.
        coroutineScope { for (id in due) launch { fire(context, id) } }
    }

    private fun take(context: Context, id: String): NotificationContent? = synchronized(this) {
        val all = scheduled(context)
        val record = all.optJSONObject(id) ?: return null
        all.remove(id)
        preferences(context).edit().putString(SCHEDULED, all.toString()).apply()
        content(record)
    }

    private fun scheduled(context: Context): JSONObject = try {
        JSONObject(preferences(context).getString(SCHEDULED, null) ?: "{}")
    } catch (error: JSONException) {
        JSONObject()
    }

    /** Returns whether Android had room: it takes 500 alarms of an app. */
    private fun arm(context: Context, id: String, at: Long): Boolean = try {
        alarms(context).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm(context, id))
        true
    } catch (error: IllegalStateException) {
        Log.w("Crosstive", "A scheduled notification got no alarm", error)
        false
    }

    private fun alarms(context: Context) = context.getSystemService(AlarmManager::class.java)

    private fun alarm(context: Context, id: String): PendingIntent = PendingIntent.getBroadcast(
        context,
        0,
        Intent(context, NotificationReceiver::class.java)
            .setAction(ACTION_FIRE)
            .setData(Uri.fromParts(SCHEME, id, null)),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

    fun scheduledId(intent: Intent): String? = intent.data?.takeIf { it.scheme == SCHEME }?.schemeSpecificPart

    private fun record(content: NotificationContent, at: Long): JSONObject = JSONObject()
        .put("atMs", at)
        .put("title", content.title)
        .put("subtitle", content.subtitle)
        .put("body", content.body)
        .put("data", content.data?.let { JSONObject(it) })
        .put("imageUri", content.imageUri)
        .put("sound", content.sound)
        .put("badge", content.badge?.toLong())
        .put("group", content.group)
        .put("channelId", content.channelIdAndroid)

    private fun content(record: JSONObject): NotificationContent {
        fun text(name: String) = if (record.has(name)) record.getString(name) else null
        val data = record.optJSONObject("data")
        return NotificationContent(
            id = null,
            title = text("title"),
            subtitle = text("subtitle"),
            body = text("body"),
            data = data?.keys()?.asSequence()?.associateWith { data.getString(it) },
            imageUri = text("imageUri"),
            sound = if (record.has("sound")) record.getBoolean("sound") else null,
            badge = if (record.has("badge")) record.getLong("badge").toUInt() else null,
            group = text("group"),
            channelIdAndroid = text("channelId")
        )
    }

    /** Opens the app's launcher activity, which hands the intent to `Crosstive.onIntent`. */
    private fun tap(context: Context, id: String, content: NotificationContent): PendingIntent? {
        val intent = Crosstive.launchIntent() ?: return null
        val data = Bundle()
        content.data?.forEach { (key, value) -> data.putString(key, value) }
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            // Android compares no extras: without it two notifications could share one intent.
            .addCategory(EXTRA + id)
            .putExtra(EXTRA + "id", id)
            .putExtra(EXTRA + "title", content.title)
            .putExtra(EXTRA + "subtitle", content.subtitle)
            .putExtra(EXTRA + "body", content.body)
            .putExtra(EXTRA + "data", data)
        return PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
    }

    /** The picture at [uri], read within [timeoutMs] in all. */
    suspend fun picture(uri: String, timeoutMs: Long = PICTURE_TIMEOUT_MS): Bitmap {
        val parsed = Uri.parse(uri)
        val bytes = when (parsed.scheme?.lowercase()) {
            "file" -> withContext(Dispatchers.IO) { readable { File(parsed.path.orEmpty()).readBytes() } }
            "https" -> download(uri, timeoutMs)
            else -> null
        } ?: throw NotificationsError.Unreadable()
        return withContext(Dispatchers.Default) { decode(bytes) }
    }

    /** Downloads [url], or `null`; at [timeoutMs] it closes the connection, which ends the read. */
    private suspend fun download(url: String, timeoutMs: Long): ByteArray? {
        val connection = readable { URL(url).openConnection() } ?: return null
        connection.connectTimeout = timeoutMs.toInt()
        connection.readTimeout = timeoutMs.toInt()
        val bytes = CompletableDeferred<ByteArray?>()
        Crosstive.scope.launch(Dispatchers.IO) {
            bytes.complete(readable { connection.getInputStream().use { it.readBytes() } })
        }
        return try {
            withTimeoutOrNull(timeoutMs) { bytes.await() }
        } finally {
            (connection as? HttpURLConnection)?.disconnect()
        }
    }

    private inline fun <T> readable(read: () -> T): T? = try {
        read()
    } catch (error: IOException) {
        null
    } catch (error: SecurityException) {
        null
    }

    private fun decode(bytes: ByteArray): Bitmap {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (bounds.outWidth / (sample * 2) >= PICTURE_WIDTH) sample *= 2
        val scaled = BitmapFactory.Options().apply { inSampleSize = sample }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, scaled)?.upright(bytes)
            ?: throw NotificationsError.Unreadable()
    }

    /** Turns a picture the way the camera was held, which Android leaves to the app. */
    private fun Bitmap.upright(bytes: ByteArray): Bitmap {
        val orientation = try {
            ExifInterface(bytes.inputStream())
                .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        } catch (_: IOException) {
            ExifInterface.ORIENTATION_NORMAL
        }
        val degrees = when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f
            ExifInterface.ORIENTATION_ROTATE_180 -> 180f
            ExifInterface.ORIENTATION_ROTATE_270 -> 270f
            else -> return this
        }
        return Bitmap.createBitmap(this, 0, 0, width, height, Matrix().apply { postRotate(degrees) }, true)
    }
}
