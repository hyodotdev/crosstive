package io.github.hyodotdev.crosstive.calls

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
        LockScreen.begin()
        Crosstive.onIntent { intent ->
            val id = intent.getStringExtra(CALL) ?: return@onIntent
            val session = CallCenter.find(id) ?: return@onIntent cancel(id)
            if (intent.getBooleanExtra(ANSWER, false)) {
                Crosstive.scope.launch { runCatching { session.answer(isOwn = false) } }
            }
        }
    }

    fun show(session: CallSession, state: CallState) {
        val isRinging = state == CallState.RINGING
        LockScreen.update()
        createChannels()
        val person = Person.Builder().setName(session.call.name).setImportant(true).build()
        val hangUp = PendingIntent.getBroadcast(
            context,
            session.key.hashCode(),
            Intent(context, HangUpReceiver::class.java).putExtra(CALL, session.key),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val open = open(session.key, false)
        val style = if (isRinging) {
            NotificationCompat.CallStyle.forIncomingCall(person, hangUp, open(session.key, true) ?: hangUp)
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
            // The time counts on after the call was on hold.
            .apply { if (state == CallState.CONNECTED) setWhen(session.answeredAt) }
            .setOngoing(true)
            .build()
        // It rings until somebody does something.
        if (isRinging) notification.flags = notification.flags or NotificationCompat.FLAG_INSISTENT
        try {
            // Apps with calls of their own need no permission for these.
            NotificationManagerCompat.from(context).notify(session.key, 0, notification)
        } catch (_: SecurityException) {
            session.refuse(CallsError.NotConfigured())
        }
    }

    fun hide(session: CallSession) {
        cancel(session.key)
        LockScreen.update()
    }

    /** Also for a call that ended with the app's process, which leaves its notification. */
    fun cancel(id: String) = NotificationManagerCompat.from(context).cancel(id, 0)

    private fun open(id: String, answers: Boolean): PendingIntent? {
        val intent = Crosstive.launchIntent() ?: return null
        intent.putExtra(CALL, id).putExtra(ANSWER, answers)
        val code = if (answers) id.hashCode() + 1 else id.hashCode()
        return PendingIntent.getActivity(
            context,
            code,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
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
