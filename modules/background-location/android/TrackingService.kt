package io.github.hyodotdev.crosstive.backgroundlocation

import android.annotation.SuppressLint
import android.app.ActivityManager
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

/**
 * Follows the device while its notification shows, which is what Android asks of an app in the
 * background. Everything runs on the main thread.
 */
class TrackingService :
    Service(),
    LocationListenerCompat {
    private val manager get() = getSystemService(LocationManager::class.java)
    private var javaScript: Job? = null
    private var newestStart = 0

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        running = this
    }

    // `BackgroundLocationModule.start` checks the permission.
    @SuppressLint("MissingPermission")
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        newestStart = startId
        // Kept, as Android starts the service again after it ended the process. None after a `stop`.
        val plan = Plan.stored(this)
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION
        } else {
            0
        }
        try {
            // Also without a plan: Android ends an app whose started service does not come this far.
            ServiceCompat.startForeground(this, NOTIFICATION_ID, notification(plan), type)
        } catch (error: SecurityException) {
            // The user took the permission back in the meantime.
            return giveUp(error)
        } catch (error: IllegalStateException) {
            // Android 12 and later can refuse it to an app in the background.
            return giveUp(error)
        }
        if (plan == null) return end()
        val provider = provider(this, plan.isExact) ?: return giveUp()
        val request = LocationRequestCompat.Builder(INTERVAL_MS)
            .setQuality(plan.quality)
            .setMinUpdateDistanceMeters(plan.distance)
            .build()
        LocationManagerCompat.removeUpdates(manager, this)
        LocationManagerCompat.requestLocationUpdates(manager, provider, request, this, mainLooper)
        if (javaScript == null) keepJavaScript()
        return START_STICKY
    }

    /** Lets JavaScript and its timers run while the app is in the background. */
    private fun keepJavaScript() {
        val before = javaScript
        javaScript = Crosstive.scope.launch { Crosstive.withJavaScript { awaitCancellation() } }
        before?.cancel()
    }

    override fun onLocationChanged(location: Location) = moved.send(listOf(location.toPosition()))

    override fun onLocationChanged(locations: List<Location>) = moved.send(locations.map { it.toPosition() })

    @SuppressLint("MissingPermission")
    override fun onDestroy() {
        running = null
        LocationManagerCompat.removeUpdates(manager, this)
        javaScript?.cancel()
        super.onDestroy()
    }

    /** Nothing follows the device from here on, and `isTracking` tells so. */
    private fun giveUp(error: Exception? = null): Int {
        Log.w(TAG, "The device is no longer followed.", error)
        Plan.clear(this)
        return end()
    }

    /** Stops, unless the app called `start` again meanwhile: that call needs the service. */
    @SuppressLint("MissingPermission")
    private fun end(): Int {
        // Android destroys the service later, and would tell of positions until then.
        LocationManagerCompat.removeUpdates(manager, this)
        stopSelf(newestStart)
        return START_NOT_STICKY
    }

    private fun notification(plan: Plan?) = NotificationCompat.Builder(this, channel())
        .setSmallIcon(Crosstive.notificationIcon)
        .setContentTitle(plan?.title)
        .setContentText(plan?.text)
        .setOngoing(true)
        .setCategory(NotificationCompat.CATEGORY_SERVICE)
        .setContentIntent(
            Crosstive.launchIntent()?.let {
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

        private var running: TrackingService? = null

        internal fun start(context: Context) =
            ContextCompat.startForegroundService(context, Intent(context, TrackingService::class.java))

        /** Call it after [Plan.clear]. A service that only starts then stops itself. */
        internal fun stop() {
            running?.end()
        }

        /** JavaScript runs anew, for example after a reload, and needs a task of its own. */
        internal fun javaScriptStarted() {
            running?.keepJavaScript()
        }

        /** Whether Android runs the service, or starts it again soon after it ended the process. */
        internal fun isAlive(context: Context): Boolean {
            // Deprecated for the services of other apps, which it no longer tells.
            @Suppress("DEPRECATION")
            val services =
                context.getSystemService(ActivityManager::class.java).getRunningServices(Int.MAX_VALUE)
            return services.any { it.service.className == TrackingService::class.java.name }
        }
    }
}
