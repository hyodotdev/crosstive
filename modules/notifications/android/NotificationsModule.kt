package io.github.hyodotdev.crosstive.notifications

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationManagerCompat
import io.github.hyodotdev.crosstive.CallOrder
import io.github.hyodotdev.crosstive.Crosstive
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.SendChannel
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.buffer
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Notifications module. */
class NotificationsModule : NotificationsSpec {
    private val context get() = Crosstive.applicationContext
    private val manager get() = NotificationManagerCompat.from(context)

    /** Open collections of `opened`. Taps wait in [waitingTaps] while there is none. */
    private val tapSinks = mutableListOf<SendChannel<NotificationResponse>>()
    private val waitingTaps = mutableListOf<NotificationResponse>()

    private val latest = LatestCall()

    init {
        Crosstive.onIntent { intent -> response(intent)?.let(::deliver) }
        // A force stop clears the alarms, and Android before 15 tells nobody.
        Crosstive.scope.launch { Notifier.restore(context) }
    }

    override suspend fun permission(): NotificationPermission = when {
        Notifier.allowed(context) -> NotificationPermission.GRANTED

        // Android 13 and later cannot tell a user who was not asked from one who said no.
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !Notifier.preferences(context).getBoolean(Notifier.ASKED, false) ->
            NotificationPermission.NOT_ASKED

        else -> NotificationPermission.DENIED
    }

    override suspend fun requestPermission(options: PermissionOptions): NotificationPermission {
        if (permission() != NotificationPermission.NOT_ASKED) return permission()
        // Without an activity on screen nothing is asked, so the user stays not asked.
        if (Crosstive.currentActivity != null) {
            Notifier.preferences(context).edit().putBoolean(Notifier.ASKED, true).apply()
        }
        Crosstive.requestPermissions(Manifest.permission.POST_NOTIFICATIONS)
        return permission()
    }

    override suspend fun openSettings() = withContext(Dispatchers.Main) {
        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
        } else {
            Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", context.packageName, null)
            )
        }
        val activity = Crosstive.currentActivity
        if (activity != null) {
            activity.startActivity(intent)
        } else {
            context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    override suspend fun show(content: NotificationContent): String {
        val id = content.id ?: UUID.randomUUID().toString()
        val call = CallOrder.current()
        val post = Notifier.prepare(context, id, content)
        latest.ifNewest(id, call) {
            Notifier.unschedule(context, id)
            post()
        }
        return id
    }

    override suspend fun schedule(content: NotificationContent, atMs: Double): String {
        if (atMs <= System.currentTimeMillis()) return show(content)
        val id = content.id ?: UUID.randomUUID().toString()
        val call = CallOrder.current()
        Notifier.check(context, content)
        // Fails now on a picture that cannot be read; the alarm reads it again.
        content.imageUri?.let { Notifier.picture(it) }
        latest.ifNewest(id, call) { Notifier.schedule(context, id, content, atMs.toLong()) }
        return id
    }

    override suspend fun scheduled(): List<String> = Notifier.scheduledIds(context)

    override suspend fun cancel(id: String) {
        latest.ifNewest(id, CallOrder.current()) {
            Notifier.unschedule(context, id)
            manager.cancel(id, 0)
        }
    }

    override suspend fun cancelAll() {
        latest.cancelAll(CallOrder.current()) {
            Notifier.unscheduleAll(context)
            manager.cancelAll()
        }
    }

    override suspend fun badge(): UInt = Notifier.badge(context).toUInt()

    override suspend fun setBadge(count: UInt) = Notifier.setBadge(context, count.toInt())

    override fun setForegroundPresentation(presentation: ForegroundPresentation) {
        Notifier.presentation = presentation
    }

    override suspend fun setChannelAndroid(channel: NotificationChannel) {
        // An existing channel keeps its importance, which the user may have changed.
        val importance = manager.getNotificationChannelCompat(channel.id)?.importance
            ?: when (channel.importance ?: ChannelImportance.DEFAULT) {
                ChannelImportance.LOW -> NotificationManagerCompat.IMPORTANCE_LOW
                ChannelImportance.DEFAULT -> NotificationManagerCompat.IMPORTANCE_DEFAULT
                ChannelImportance.HIGH -> NotificationManagerCompat.IMPORTANCE_HIGH
            }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return Notifier.keepImportance(context, channel.id, importance)
        }
        manager.createNotificationChannel(
            NotificationChannelCompat.Builder(channel.id, importance)
                .setName(channel.name)
                .setDescription(channel.description)
                .setVibrationEnabled(channel.vibration ?: true)
                .build()
        )
    }

    override suspend fun deleteChannelAndroid(id: String) = manager.deleteNotificationChannel(id)

    override fun received(): Flow<Notification> = Notifier.arrivals.flow

    override fun opened(): Flow<NotificationResponse> = callbackFlow {
        synchronized(tapSinks) {
            waitingTaps.forEach { trySend(it) }
            waitingTaps.clear()
            tapSinks += channel
        }
        awaitClose { synchronized(tapSinks) { tapSinks -= channel } }
    }.buffer(Channel.UNLIMITED)

    private fun deliver(tap: NotificationResponse) {
        synchronized(tapSinks) {
            if (tapSinks.isEmpty()) {
                waitingTaps.add(tap)
            } else {
                tapSinks.forEach { it.trySend(tap) }
            }
        }
    }

    /** The tap an intent carries: one on this module's notification, or on Firebase's. */
    private fun response(intent: Intent): NotificationResponse? {
        // Opening the app from the recent apps repeats the intent of the tap that started it.
        if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return null
        val extras = intent.extras ?: return null
        val id = extras.getString(Notifier.EXTRA + "id")
        if (id != null) {
            val notification = Notification(
                id = id,
                title = extras.getString(Notifier.EXTRA + "title"),
                subtitle = extras.getString(Notifier.EXTRA + "subtitle"),
                body = extras.getString(Notifier.EXTRA + "body"),
                data = strings(extras.getBundle(Notifier.EXTRA + "data") ?: Bundle()),
                remote = false
            )
            intent.removeExtra(Notifier.EXTRA + "id")
            return NotificationResponse(notification, null)
        }
        val messageId = extras.getString("google.message_id") ?: return null
        intent.removeExtra("google.message_id")
        // Firebase puts extras of its own beside the message's data.
        val data = strings(extras) { key ->
            key != "from" && key != "collapse_key" && !key.startsWith("google.") && !key.startsWith("gcm.")
        }
        return NotificationResponse(Notification(messageId, null, null, null, data, true), null)
    }

    /** The text values of a bundle; Firebase's own extras hold numbers, so `keep` skips them. */
    private fun strings(bundle: Bundle, keep: (String) -> Boolean = { true }): Map<String, String> =
        bundle.keySet().filter(keep).mapNotNull { key -> bundle.getString(key)?.let { key to it } }.toMap()
}
