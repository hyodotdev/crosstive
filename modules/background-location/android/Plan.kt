package io.github.hyodotdev.crosstive.backgroundlocation

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import androidx.core.content.edit
import androidx.core.location.LocationRequestCompat

/** What `start` was called with. It is kept, since Android may start the service again on its own. */
internal class Plan(val title: String, val text: String?, val quality: Int, val distance: Float) {
    val isExact get() = quality == LocationRequestCompat.QUALITY_HIGH_ACCURACY

    fun store(context: Context) = preferences(context).edit {
        putString(TITLE, title)
        putString(TEXT, text)
        putInt(QUALITY, quality)
        putFloat(DISTANCE, distance)
    }

    companion object {
        private const val TITLE = "title"
        private const val TEXT = "text"
        private const val QUALITY = "quality"
        private const val DISTANCE = "distance"

        private fun preferences(context: Context) =
            context.getSharedPreferences("crosstive.background-location.plan", Context.MODE_PRIVATE)

        fun of(options: TrackingOptions) = Plan(
            title = options.notificationAndroid.title,
            text = options.notificationAndroid.text,
            quality = when (options.accuracy ?: TrackingAccuracy.BALANCED) {
                TrackingAccuracy.LOW -> LocationRequestCompat.QUALITY_LOW_POWER
                TrackingAccuracy.BALANCED -> LocationRequestCompat.QUALITY_BALANCED_POWER_ACCURACY
                TrackingAccuracy.HIGH -> LocationRequestCompat.QUALITY_HIGH_ACCURACY
            },
            // Android refuses NaN and infinity.
            distance = (options.distance ?: 10.0).toFloat().coerceAtMost(Float.MAX_VALUE)
                .takeIf { it > 0 } ?: 0f
        )

        fun stored(context: Context): Plan? = preferences(context).run {
            val title = getString(TITLE, null) ?: return null
            Plan(title, getString(TEXT, null), getInt(QUALITY, 0), getFloat(DISTANCE, 0f))
        }

        fun clear(context: Context) = preferences(context).edit { clear() }
    }
}

/** The best source that the permission allows and that is turned on. */
internal fun provider(context: Context, exact: Boolean): String? {
    val manager = context.getSystemService(LocationManager::class.java)
    val sources = buildList {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(LocationManager.FUSED_PROVIDER)
        if (!exact) add(LocationManager.NETWORK_PROVIDER)
        if (context.isAllowed(Manifest.permission.ACCESS_FINE_LOCATION)) add(LocationManager.GPS_PROVIDER)
        add(LocationManager.NETWORK_PROVIDER)
    }
    return sources.firstOrNull(manager.getProviders(true)::contains)
}

internal fun Context.isAllowed(permission: String) =
    checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

internal fun Location.toPosition() = TrackedPosition(
    latitude = latitude,
    longitude = longitude,
    accuracy = accuracy.toDouble(),
    altitude = if (hasAltitude()) altitude else null,
    speed = if (hasSpeed()) speed.toDouble() else null,
    course = if (hasBearing()) bearing.toDouble() else null,
    at = time.toDouble()
)
