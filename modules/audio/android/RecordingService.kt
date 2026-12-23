package io.github.hyodotdev.crosstive.audio

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import io.github.hyodotdev.crosstive.Crosstive

/** Shows that the app records, which is what Android asks of an app in the background. */
class RecordingService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        } else {
            0
        }
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(intent), type)
        } catch (error: RuntimeException) {
            // The app left the screen in the meantime.
            Log.w("CrosstiveAudio", error)
            stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun notification(intent: Intent?) = NotificationCompat.Builder(this, channel())
        .setSmallIcon(Crosstive.notificationIcon)
        .setContentTitle(intent?.getStringExtra(TITLE))
        .setContentText(intent?.getStringExtra(TEXT))
        .setOngoing(true)
        .setCategory(NotificationCompat.CATEGORY_SERVICE)
        .setContentIntent(
            packageManager.getLaunchIntentForPackage(packageName)?.let {
                PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE)
            }
        )
        .build()

    private fun channel(): String {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val name = applicationInfo.loadLabel(packageManager)
            val channel = NotificationChannel(CHANNEL, name, NotificationManager.IMPORTANCE_LOW)
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
        return CHANNEL
    }

    internal companion object {
        private const val NOTIFICATION_ID = 0x10CA7105
        private const val CHANNEL = "crosstive.recording"
        private const val TITLE = "title"
        private const val TEXT = "text"

        /** Starts it before the microphone, while the app is on the screen. */
        fun start(context: Context, notification: RecordingNotification) {
            // Android ends an app whose service lacks it.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                val permission = Manifest.permission.FOREGROUND_SERVICE_MICROPHONE
                if (context.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
                    throw AudioError.Failed("Add $permission to android.permissions in crosstive.json.")
                }
            }
            val intent = Intent(context, RecordingService::class.java)
                .putExtra(TITLE, notification.title)
                .putExtra(TEXT, notification.text)
            try {
                ContextCompat.startForegroundService(context, intent)
            } catch (error: IllegalStateException) {
                throw AudioError.Failed(error.message ?: "Android starts no recording in the background.")
            }
        }

        fun stop(context: Context) = context.stopService(Intent(context, RecordingService::class.java))
    }
}
