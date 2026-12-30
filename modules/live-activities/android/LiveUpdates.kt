package io.github.hyodotdev.crosstive.liveactivities

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.edit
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

    /** Ten years: a time that never comes, for what `end` takes away. */
    private const val NEVER = 10L * 365 * 24 * 60 * 60 * 1000
    private val COLOR = Regex("#[0-9A-Fa-f]{6}")

    val removals = Broadcast<RemovedLiveActivity>(waits = true)

    /** Take the time off when it has run out, which Android counts below zero. */
    private val clocks = ConcurrentHashMap<String, Job>()

    /** Until when what `end` left stays. The system keeps that time also when the app's process ends. */
    private val keptUntil by lazy {
        context.getSharedPreferences("crosstive-live-activities", Context.MODE_PRIVATE)
    }

    private val order = LatestCall()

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

    suspend fun show(id: String, content: LiveActivityContent, alert: Boolean, isNew: Boolean) {
        if (!isNew && id !in running()) throw LiveActivitiesError.NotFound()
        content.check()
        val call = order.next()
        val picture = content.imageUri?.let { picture(it) }
        // The picture took its time, and the app or the user may have ended it meanwhile.
        if (order.isPassed(id, call)) return
        if (!isNew && id !in running()) throw LiveActivitiesError.NotFound()
        val now = System.currentTimeMillis()
        val endsAt = content.endsAt?.toLong()
        val isOver = endsAt != null && endsAt <= now
        if (!post(id, call, build(id, content, picture, alert, runsOut = isOver))) return
        if (endsAt == null || isOver) return
        clocks[id] =
            Crosstive.scope.launch {
                delay(endsAt - now)
                if (id !in running()) return@launch
                post(id, call, build(id, content, picture, alert = false, runsOut = true))
            }
    }

    suspend fun end(id: String, content: LiveActivityContent?, keepMs: Double?) {
        val call = order.next()
        if (content == null || id !in running()) {
            // Also for one that is only about to start.
            order.ifNewest(id, call) {
                clocks.remove(id)?.cancel()
                // One that ended with content stays as long as it was told to.
                if (shown().none { it.tag == id && !it.isOngoing }) manager.cancel(id, NUMBER)
            }
            taken { id !in running() }
            return
        }
        content.check()
        val picture = content.imageUri?.let { picture(it) }
        // The user may have swiped it away meanwhile.
        if (id !in running()) return
        val last = builder(id, content, picture, runsOut = true).setAutoCancel(true).setSilent(true)
        if (keepMs != null) {
            val time = keepMs.toLong().coerceIn(1, NEVER)
            last.setTimeoutAfter(time)
            val now = System.currentTimeMillis()
            keptUntil.edit {
                keptUntil.all.forEach { (old, until) -> if (until as Long <= now) remove(old) }
                putLong(id, now + time)
            }
        }
        post(id, call, last.build())
    }

    /** Waits a moment for the system, which takes everything in later and which `running` asks. */
    private suspend fun taken(isIn: () -> Boolean) {
        withTimeoutOrNull(1_000) { while (!isIn()) delay(20) }
    }

    /** Shows it, unless a later call for [id] was faster. Returns whether it did. */
    // `allowed` confirms that the app may post.
    @SuppressLint("MissingPermission")
    private suspend fun post(id: String, call: Int, notification: Notification): Boolean {
        if (!allowed()) throw LiveActivitiesError.PermissionDenied()
        manager.createNotificationChannel(
            NotificationChannelCompat
                .Builder(CHANNEL, NotificationManagerCompat.IMPORTANCE_DEFAULT)
                .setName("Live activities")
                .setShowBadge(false)
                .build()
        )
        val isShown = try {
            order.ifNewest(id, call) { manager.notify(id, NUMBER, notification) }
        } catch (error: SecurityException) {
            throw LiveActivitiesError.PermissionDenied()
        }
        if (!isShown) return false
        val clock = clocks.remove(id)
        // One that ended with content may still show with the same id.
        val isOngoing = notification.flags and Notification.FLAG_ONGOING_EVENT != 0
        taken { shown().any { it.tag == id && it.isOngoing == isOngoing } }
        clock?.cancel()
        return true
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
        // Android 7 has no channel that brings the sound.
        .setDefaults(NotificationCompat.DEFAULT_SOUND)
        .setSilent(!alert)
        .setDeleteIntent(removal(id))
        .apply { if (isKept(id)) setTimeoutAfter(NEVER) }
        .build()

    /**
     * Whether the time that [end] gave an earlier one with this id may still go on. Until Android 15
     * it takes away what has the id by then, unless another time replaces it.
     */
    private fun isKept(id: String) = keptUntil.getLong(id, 0) > System.currentTimeMillis()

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
        val endsAt = content.endsAt?.toLong().takeUnless { runsOut }
        val startedAt = content.startedAt?.toLong().takeIf { content.endsAt == null && !runsOut }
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
        val intent = Crosstive.launchIntent() ?: return null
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
            } ?: throw LiveActivitiesError.Unreadable()
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (minOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= PICTURE_SIDE) sample *= 2
        val scaled = BitmapFactory.Options().apply { inSampleSize = sample }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, scaled)?.upright(bytes)
            ?: throw LiveActivitiesError.Unreadable()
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
            if (!holds) throw LiveActivitiesError.InvalidInput(message)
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
