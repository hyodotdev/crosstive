package io.github.hyodotdev.crosstive.alarms

import android.app.Notification
import android.app.PendingIntent
import android.content.Intent
import android.graphics.Color
import android.text.format.DateUtils
import androidx.core.app.NotificationChannelCompat
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import io.github.hyodotdev.crosstive.Crosstive

/** The notifications of alarms: one that rings, and the time a timer has left. */
internal object AlarmNotices {
    private const val RINGING = "crosstive-alarms-ringing"
    private const val RUNNING = "crosstive-alarms-running"
    private val context get() = Crosstive.applicationContext
    private val manager get() = NotificationManagerCompat.from(context)

    /** Shows the time that runs. [RingService] shows one that rings. */
    fun show(alarm: StoredAlarm) {
        when (alarm.state) {
            AlarmState.COUNTING_DOWN, AlarmState.PAUSED -> try {
                manager.notify(alarm.id, 0, running(alarm))
            } catch (_: SecurityException) {
                // It rings also without the user's word for notifications.
            }

            else -> hide(alarm.id)
        }
    }

    fun hide(id: String) = manager.cancel(id, 0)

    fun ringing(alarm: StoredAlarm): Notification {
        val screen = PendingIntent.getActivity(
            context,
            0,
            Intent(context, RingActivity::class.java)
                // Android compares no extras, and would open the screen of another alarm.
                .addCategory(alarm.id)
                .putExtra(RingActivity.ID, alarm.id),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val stop = AlarmBook.intent(AlarmReceiver.STOP, alarm.id)
        val builder = builder(alarm, RINGING)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setContentIntent(screen)
            .setFullScreenIntent(screen, true)
            .setDeleteIntent(stop)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
        if (alarm.snoozeMinutes > 0) {
            builder.addAction(0, alarm.snoozeText, AlarmBook.intent(AlarmReceiver.SNOOZE, alarm.id))
        }
        return builder.addAction(0, alarm.stopText, stop).build()
    }

    private fun running(alarm: StoredAlarm): Notification {
        val builder = builder(alarm, RUNNING)
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .setContentIntent(app())
            .setOnlyAlertOnce(true)
        if (alarm.state == AlarmState.PAUSED) {
            builder
                .setContentText("${alarm.pausedText} · ${DateUtils.formatElapsedTime(alarm.leftMs / 1000)}")
                .addAction(0, alarm.resumeText, AlarmBook.intent(AlarmReceiver.RESUME, alarm.id))
        } else {
            builder
                .setWhen(alarm.nextMs)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
            // A pause would hold the later days too.
            if (alarm.weekdays.isEmpty()) {
                builder.addAction(0, alarm.pauseText, AlarmBook.intent(AlarmReceiver.PAUSE, alarm.id))
            }
        }
        return builder
            .addAction(0, alarm.stopText, AlarmBook.intent(AlarmReceiver.END, alarm.id))
            .build()
    }

    private fun builder(alarm: StoredAlarm, channel: String): NotificationCompat.Builder {
        createChannels()
        return NotificationCompat.Builder(context, channel)
            .setSmallIcon(Crosstive.notificationIcon)
            .setContentTitle(alarm.title)
            .setColor(alarm.tint)
            .setOngoing(true)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
    }

    private fun app(): PendingIntent? = Crosstive.launchIntent()?.let {
        PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
    }

    private fun createChannels() {
        // Silent: [RingService] plays the sound, until somebody stops it.
        manager.createNotificationChannel(
            NotificationChannelCompat.Builder(RINGING, NotificationManagerCompat.IMPORTANCE_HIGH)
                .setName(context.getString(R.string.crosstive_alarms_ringing))
                .setSound(null, null)
                .build()
        )
        manager.createNotificationChannel(
            NotificationChannelCompat.Builder(RUNNING, NotificationManagerCompat.IMPORTANCE_LOW)
                .setName(context.getString(R.string.crosstive_alarms_running))
                .build()
        )
    }
}

internal val StoredAlarm.stopText get() = stopLabel.or(R.string.crosstive_alarms_stop)
internal val StoredAlarm.snoozeText get() = snoozeLabel.or(R.string.crosstive_alarms_snooze)
private val StoredAlarm.pauseText get() = pauseLabel.or(R.string.crosstive_alarms_pause)
private val StoredAlarm.resumeText get() = resumeLabel.or(R.string.crosstive_alarms_resume)
private val StoredAlarm.pausedText get() = pausedLabel.or(R.string.crosstive_alarms_paused)

/** The color of the buttons. */
internal val StoredAlarm.tint get() = Color.parseColor(color.ifEmpty { "#0A84FF" })

private fun String.or(text: Int) = ifEmpty { Crosstive.applicationContext.getString(text) }
