package io.github.hyodotdev.crosstive.calls

import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.telecom.DisconnectCause
import android.view.WindowManager
import androidx.annotation.RequiresApi
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.launch

private const val CALL = "crosstive.call"
private const val ANSWER = "crosstive.call.answer"

/** The notification of a call, which rings, opens the app over the lock screen, and has its buttons. */
@RequiresApi(Build.VERSION_CODES.O)
internal object CallScreen {
    private const val RINGING = "crosstive-calls-ringing"
    private const val RUNNING = "crosstive-calls-running"
    private val context get() = Crosstive.applicationContext

    /** Hears of the notification's taps, which open the app. */
    fun begin() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        Crosstive.onIntent { intent ->
            val id = intent.getStringExtra(CALL) ?: return@onIntent
            val session = CallCenter.find(id) ?: return@onIntent cancel(id)
            Crosstive.currentActivity?.let { showOverLock(it, true) }
            if (intent.getBooleanExtra(ANSWER, false)) {
                Crosstive.scope.launch { runCatching { session.answer(isOwn = false) } }
            }
        }
    }

    fun show(session: CallSession, state: CallState) {
        val isRinging = state == CallState.RINGING
        createChannels()
        val person = Person.Builder().setName(session.call.name).setImportant(true).build()
        val hangUp = PendingIntent.getBroadcast(
            context,
            session.id.hashCode(),
            Intent(context, HangUpReceiver::class.java).putExtra(CALL, session.id),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val open = open(session.id, false)
        val style = if (isRinging) {
            NotificationCompat.CallStyle.forIncomingCall(person, hangUp, open(session.id, true) ?: hangUp)
        } else {
            NotificationCompat.CallStyle.forOngoingCall(person, hangUp)
        }.setIsVideo(session.call.video == true)
        val notification = NotificationCompat.Builder(context, if (isRinging) RINGING else RUNNING)
            .setSmallIcon(Crosstive.notificationIcon)
            .setStyle(style)
            .setContentIntent(open)
            // Android shows this kind of notification only with a screen to open, or for a service.
            .setFullScreenIntent(open, isRinging)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setUsesChronometer(state == CallState.CONNECTED)
            .setOngoing(true)
            .build()
        // It rings until somebody does something.
        if (isRinging) notification.flags = notification.flags or NotificationCompat.FLAG_INSISTENT
        try {
            // Apps with calls of their own need no permission for these.
            NotificationManagerCompat.from(context).notify(session.id, 0, notification)
        } catch (_: SecurityException) {
            session.refuse(CallsError.NotAllowed())
        }
    }

    fun hide(session: CallSession) {
        cancel(session.id)
        if (CallCenter.all().none { it !== session }) {
            Crosstive.scope.launch { Crosstive.currentActivity?.let { showOverLock(it, false) } }
        }
    }

    /** Also for a call that ended with the app's process, which leaves its notification. */
    fun cancel(id: String) = NotificationManagerCompat.from(context).cancel(id, 0)

    private fun open(id: String, answers: Boolean): PendingIntent? {
        val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
        intent.putExtra(CALL, id).putExtra(ANSWER, answers)
        val code = if (answers) id.hashCode() + 1 else id.hashCode()
        return PendingIntent.getActivity(
            context,
            code,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    /** The app comes over the lock screen only for a call. */
    private fun showOverLock(activity: Activity, shows: Boolean) = activity.runOnUiThread {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            activity.setShowWhenLocked(shows)
            activity.setTurnScreenOn(shows)
        } else {
            @Suppress("DEPRECATION")
            val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            if (shows) activity.window.addFlags(flags) else activity.window.clearFlags(flags)
        }
    }

    private fun createChannels() {
        val manager = context.getSystemService(NotificationManager::class.java)
        val ringing = NotificationChannel(
            RINGING,
            context.getString(R.string.crosstive_calls_ringing),
            NotificationManager.IMPORTANCE_HIGH
        )
        ringing.setSound(
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
            AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build()
        )
        ringing.enableVibration(true)
        manager.createNotificationChannel(ringing)
        manager.createNotificationChannel(
            NotificationChannel(
                RUNNING,
                context.getString(R.string.crosstive_calls_running),
                NotificationManager.IMPORTANCE_LOW
            )
        )
    }
}

/** The notification's button that refuses or ends a call, which needs no screen. */
class HangUpReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val id = intent.getStringExtra(CALL) ?: return
        val session = CallCenter.find(id) ?: return CallScreen.cancel(id)
        Crosstive.scope.launch { session.end(DisconnectCause.LOCAL, isOwn = false) }
    }
}
