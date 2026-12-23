package io.github.hyodotdev.crosstive.liveactivities

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The live activities, which are ongoing notifications. Android 16 promotes them to Live
 * Updates. The system is asked which ones run, because they outlive the process.
 */
internal object LiveUpdates {
    private const val CHANNEL = "crosstive.live-activities"

    /** The number all have; the tag tells them apart. */
    private const val NUMBER = 0x6c697665
    private const val SCHEME = "crosstive-live-activity"
    private const val PICTURE_SIDE = 256
    private const val PICTURE_TIMEOUT_MS = 10_000
    private const val STEP_LENGTH = 100
    private val COLOR = Regex("#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?")

    val removals = Broadcast<RemovedLiveActivity>(waits = true)

    /** Take the time off when it has run out, which Android counts below zero. */
    private val clocks = ConcurrentHashMap<String, Job>()

    private val context get() = Crosstive.applicationContext
    private val manager get() = NotificationManagerCompat.from(context)

    fun allowed(): Boolean = manager.areNotificationsEnabled() &&
        manager.getNotificationChannelCompat(CHANNEL)?.importance !=
        NotificationManagerCompat.IMPORTANCE_NONE

    fun running(): List<String> = shown().filter { it.isOngoing }.mapNotNull { it.tag }

    private fun shown() = context
        .getSystemService(NotificationManager::class.java)
        .activeNotifications
        .filter { it.id == NUMBER }

    suspend fun show(id: String, content: LiveActivityContent, alert: Boolean) {
        content.check()
        val picture = content.imageUri?.let { picture(it) }
        val now = System.currentTimeMillis()
        val endsAt = content.endsAtMs?.toLong()
        post(id, build(id, content, picture, alert, runsOut = endsAt != null && endsAt <= now))
        if (endsAt == null || endsAt <= now) return
        clocks[id] =
            Crosstive.scope.launch {
                delay(endsAt - now)
                if (id in running()) post(id, build(id, content, picture, alert = false, runsOut = true))
            }
    }

    suspend fun end(id: String, content: LiveActivityContent?, keepSeconds: Double?) {
        if (content == null) {
            clocks.remove(id)?.cancel()
            return manager.cancel(id, NUMBER)
        }
        content.check()
        val picture = content.imageUri?.let { picture(it) }
        val last = builder(id, content, picture, runsOut = true).setAutoCancel(true).setSilent(true)
        if (keepSeconds != null) last.setTimeoutAfter((keepSeconds * 1000).toLong().coerceAtLeast(1))
        post(id, last.build())
    }

    // `allowed` confirmed the app may post.
    @SuppressLint("MissingPermission")
    private suspend fun post(id: String, notification: Notification) {
        if (!allowed()) throw LiveActivitiesError.NotPermitted()
        manager.createNotificationChannel(
            NotificationChannelCompat
                .Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_DEFAULT)
                .setName("Live activities")
                .setShowBadge(false)
                .build()
        )
        val clock = clocks.remove(id)
        try {
            manager.notify(id, NUMBER, notification)
        } catch (error: SecurityException) {
            throw LiveActivitiesError.NotPermitted()
        }
        // The system takes it in later, and `running` asks the system.
        withTimeoutOrNull(1_000) { while (shown().none { it.tag == id }) delay(20) }
        clock?.cancel()
    }

    private fun build(
        id: String,
        content: LiveActivityContent,
        picture: Bitmap?,
        alert: Boolean,
        runsOut: Boolean
    ): Notification = builder(id, content, picture, runsOut)
        .setOngoing(true)
        .setRequestPromotedOngoing(true)
        .setSilent(!alert)
        .setDeleteIntent(removal(id))
        .build()

    private fun builder(
        id: String,
        content: LiveActivityContent,
        picture: Bitmap?,
        runsOut: Boolean
    ): NotificationCompat.Builder {
        val color = content.color?.let(Color::parseColor)
        val builder =
            NotificationCompat
                .Builder(context, CHANNEL)
                .setSmallIcon(Crosstive.notificationIcon)
                .setContentTitle(content.title)
                .setContentText(content.text)
                .setLargeIcon(picture)
                .setShortCriticalText(content.shortText)
                .setSubText(content.shortText)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS)
                .setContentIntent(opening(id, 0, content.url))
        if (color != null) builder.setColor(color)
        val endsAt = content.endsAtMs?.toLong().takeUnless { runsOut }
        val startedAt = content.startedAtMs?.toLong().takeIf { content.endsAtMs == null && !runsOut }
        val time = endsAt ?: startedAt
        builder.setShowWhen(time != null)
        if (time != null) {
            builder.setWhen(time).setUsesChronometer(true).setChronometerCountDown(endsAt != null)
        }
        content.buttons?.forEachIndexed { index, button ->
            builder.addAction(0, button.title, opening(id, index + 1, button.url))
        }
        val progress = content.progress
        if (progress == null) {
            builder.setStyle(NotificationCompat.BigTextStyle().bigText(content.text))
        } else {
            val steps = content.steps?.toInt() ?: 1
            val segments =
                List(steps) {
                    NotificationCompat.ProgressStyle
                        .Segment(STEP_LENGTH)
                        .apply { if (color != null) setColor(color) }
                }
            builder.setStyle(
                NotificationCompat
                    .ProgressStyle()
                    .setProgressSegments(segments)
                    .setProgress((progress * steps * STEP_LENGTH).roundToInt())
            )
        }
        return builder
    }

    /** Opens the app, with [url] for `Linking` when there is one. */
    private fun opening(id: String, place: Int, url: String?): PendingIntent? {
        val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (url != null) intent.setAction(Intent.ACTION_VIEW).setData(Uri.parse(url))
        return PendingIntent.getActivity(
            context,
            "$id/$place".hashCode(),
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
    }

    private fun removal(id: String): PendingIntent = PendingIntent.getBroadcast(
        context,
        0,
        Intent(context, RemovalReceiver::class.java).setData(Uri.fromParts(SCHEME, id, null)),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )

    private suspend fun picture(uri: String): Bitmap = withContext(Dispatchers.IO) {
        val bytes =
            try {
                read(Uri.parse(uri), uri)
            } catch (error: IOException) {
                null
            } catch (error: SecurityException) {
                null
            } ?: throw LiveActivitiesError.ImageUnreadable()
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (minOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= PICTURE_SIDE) sample *= 2
        val scaled = BitmapFactory.Options().apply { inSampleSize = sample }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, scaled)
            ?: throw LiveActivitiesError.ImageUnreadable()
    }

    private fun read(parsed: Uri, uri: String): ByteArray? = when (parsed.scheme?.lowercase()) {
        "file" -> {
            File(parsed.path.orEmpty()).readBytes()
        }

        "https" -> {
            val connection = URL(uri).openConnection()
            connection.connectTimeout = PICTURE_TIMEOUT_MS
            connection.readTimeout = PICTURE_TIMEOUT_MS
            connection.getInputStream().use { it.readBytes() }
        }

        else -> {
            null
        }
    }

    /** The same rules as `check` in the Swift implementation. */
    private fun LiveActivityContent.check() {
        fun require(holds: Boolean, message: String) {
            if (!holds) throw LiveActivitiesError.InvalidContent(message)
        }
        require(title.isNotEmpty(), "`title` is empty.")
        require(progress?.let { it in 0.0..1.0 } != false, "`progress` goes from 0 to 1.")
        require(steps?.let { it in 2u..12u } != false, "`steps` goes from 2 to 12.")
        require(color?.matches(COLOR) != false, "`color` is not a `#RRGGBB`.")
        require((buttons?.size ?: 0) <= 2, "There is room for two buttons.")
        for (link in listOfNotNull(url) + buttons.orEmpty().map { it.url }) {
            require(Uri.parse(link).scheme != null, "`$link` is not a URL.")
        }
    }
}
