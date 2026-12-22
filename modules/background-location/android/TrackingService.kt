package io.github.hyodotdev.crosstive.backgroundlocation

import android.annotation.SuppressLint
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import androidx.core.location.LocationListenerCompat
import androidx.core.location.LocationManagerCompat
import androidx.core.location.LocationRequestCompat
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.Job
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.launch

/** Follows the device while its notification shows, which is what Android asks of an app in the background. */
class TrackingService :
    Service(),
    LocationListenerCompat {
    private val manager get() = getSystemService(LocationManager::class.java)
    private var javaScript: Job? = null

    override fun onBind(intent: Intent?): IBinder? = null

    // `BackgroundLocationModule.start` checks the permission.
    @SuppressLint("MissingPermission")
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Android starts the service again after it ended the process, without the intent.
        val plan = Plan.stored(this) ?: return stop()
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
        } else {
            0
        }
        try {
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(plan), type)
        } catch (error: SecurityException) {
            // The user took the permission back in the meantime.
            Log.w(TAG, error)
            return stop()
        }
        val provider = provider(this, plan.isExact) ?: return stop()
        val request = LocationRequestCompat.Builder(INTERVAL_MS)
            .setQuality(plan.quality)
            .setMinUpdateDistanceMeters(plan.distance)
            .build()
        LocationManagerCompat.removeUpdates(manager, this)
        LocationManagerCompat.requestLocationUpdates(manager, provider, request, this, mainLooper)
        if (javaScript == null) {
            javaScript = Crosstive.scope.launch { Crosstive.withJavaScript { awaitCancellation() } }
        }
        return START_STICKY
    }

    override fun onLocationChanged(location: Location) = moved.send(listOf(location.toPosition()))

    override fun onLocationChanged(locations: List<Location>) = moved.send(locations.map { it.toPosition() })

    @SuppressLint("MissingPermission")
    override fun onDestroy() {
        LocationManagerCompat.removeUpdates(manager, this)
        javaScript?.cancel()
        super.onDestroy()
    }

    private fun stop(): Int {
        stopSelf()
        return START_NOT_STICKY
    }

    private fun notification(plan: Plan) = NotificationCompat.Builder(this, channel())
        .setSmallIcon(Crosstive.notificationIcon)
        .setContentTitle(plan.title)
        .setContentText(plan.text)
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

    companion object {
        /** Keeps the positions from before JavaScript listens. */
        internal val moved = Broadcast<List<TrackedPosition>>(waits = true)
        private const val INTERVAL_MS = 1_000L
        private const val NOTIFICATION_ID = 0x10CA7104
        private const val CHANNEL = "crosstive.background-location"
        private const val TAG = "CrosstiveBackgroundLocation"

        internal fun start(context: Context) =
            ContextCompat.startForegroundService(context, Intent(context, TrackingService::class.java))

        internal fun stop(context: Context) =
            context.stopService(Intent(context, TrackingService::class.java))
    }
}
