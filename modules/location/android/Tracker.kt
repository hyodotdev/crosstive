package io.github.hyodotdev.crosstive.location

import android.annotation.SuppressLint
import android.content.Context
import android.location.Location
import android.location.LocationManager
import androidx.core.location.LocationListenerCompat
import androidx.core.location.LocationManagerCompat
import androidx.core.location.LocationRequestCompat
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive

/** Follows the device for `watch`, on the main thread. */
internal class Tracker(private val context: Context, private val manager: LocationManager) :
    LocationListenerCompat {
    val moved = Broadcast<Position>()
    val lost = Broadcast<LocationLoss>()

    // The caller checks the permission.
    @SuppressLint("MissingPermission")
    fun watch(provider: String, accuracy: LocationAccuracy, distance: Double) {
        unwatch()
        // Android refuses NaN and infinity.
        val meters = distance.toFloat().coerceAtMost(Float.MAX_VALUE).takeIf { it > 0 } ?: 0f
        val request = LocationRequestCompat.Builder(INTERVAL_MS)
            .setQuality(accuracy.quality)
            .setMinUpdateDistanceMeters(meters)
            .build()
        LocationManagerCompat.requestLocationUpdates(manager, provider, request, this, context.mainLooper)
    }

    @SuppressLint("MissingPermission")
    fun unwatch() = LocationManagerCompat.removeUpdates(manager, this)

    override fun onLocationChanged(location: Location) {
        // iOS pauses in the background, and Android only slows down.
        if (Crosstive.currentActivity != null) moved.send(location.toPosition())
    }

    override fun onProviderDisabled(provider: String) {
        unwatch()
        lost.send(LocationLoss(LocationLossReason.UNAVAILABLE, "Location was turned off."))
    }

    private companion object {
        const val INTERVAL_MS = 1_000L
    }
}

internal val LocationAccuracy.quality: Int
    get() = when (this) {
        LocationAccuracy.LOW -> LocationRequestCompat.QUALITY_LOW_POWER
        LocationAccuracy.BALANCED -> LocationRequestCompat.QUALITY_BALANCED_POWER_ACCURACY
        LocationAccuracy.HIGH -> LocationRequestCompat.QUALITY_HIGH_ACCURACY
    }

internal fun Location.toPosition() = Position(
    latitude = latitude,
    longitude = longitude,
    accuracy = accuracy.toDouble(),
    altitude = if (hasAltitude()) altitude else null,
    speed = if (hasSpeed()) speed.toDouble() else null,
    course = if (hasBearing()) bearing.toDouble() else null,
    time = time.toDouble()
)
