package io.github.hyodotdev.crosstive.backgroundlocation

import android.Manifest
import android.content.Context
import android.location.LocationManager
import android.os.Build
import androidx.core.location.LocationManagerCompat
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the BackgroundLocation module. */
class BackgroundLocationModule : BackgroundLocationSpec {
    private val context: Context get() = Crosstive.applicationContext

    // Runs while the app launches, for areas a forced stop ended.
    init {
        Crosstive.scope.launch { Areas.resume(context, onlyIfLost = true) }
    }

    override suspend fun requestPermission(): BackgroundLocationPermission {
        if (!context.isAllowed(FINE)) Crosstive.requestPermissions(COARSE, FINE)
        // Android asks for this one only after the user allowed the others.
        if (hasAlways && context.isAllowed(COARSE) && !context.isAllowed(ALWAYS)) {
            Crosstive.requestPermissions(ALWAYS)
        }
        return permission()
    }

    override suspend fun permission(): BackgroundLocationPermission =
        when (Crosstive.permissionAccess(COARSE)) {
            PermissionAccess.GRANTED ->
                if (!hasAlways || context.isAllowed(ALWAYS)) {
                    BackgroundLocationPermission.ALWAYS
                } else {
                    BackgroundLocationPermission.WHILE_IN_USE
                }

            PermissionAccess.DENIED -> BackgroundLocationPermission.DENIED

            PermissionAccess.NOT_ASKED -> BackgroundLocationPermission.NOT_ASKED
        }

    override suspend fun start(options: TrackingOptions) {
        if (!context.isAllowed(COARSE)) throw BackgroundLocationError.PermissionDenied()
        // Android starts no service with the location from the background.
        if (Crosstive.currentActivity == null) throw BackgroundLocationError.Busy()
        val plan = Plan.of(options)
        provider(context, plan.isExact) ?: throw BackgroundLocationError.Unavailable()
        plan.store(context)
        TrackingService.start(context)
    }

    override suspend fun stop() {
        Plan.clear(context)
        withContext(Dispatchers.Main) { TrackingService.stop() }
    }

    // A plan outlives a restart of the device and a forced stop, and the service does not.
    override suspend fun isTracking(): Boolean =
        Plan.stored(context) != null && TrackingService.isAlive(context)

    override fun moved(): Flow<List<TrackedPosition>> {
        Crosstive.scope.launch(Dispatchers.Main) { TrackingService.javaScriptStarted() }
        return TrackingService.moved.flow
    }

    override suspend fun setAreas(areas: List<Area>) {
        if (areas.isNotEmpty()) {
            if (permission() != BackgroundLocationPermission.ALWAYS || !context.isAllowed(FINE)) {
                throw BackgroundLocationError.PermissionDenied()
            }
            val manager = context.getSystemService(LocationManager::class.java)
            if (!LocationManagerCompat.isLocationEnabled(manager)) throw BackgroundLocationError.Unavailable()
        }
        validate(areas)
        Areas.watch(context, areas)
    }

    private fun validate(areas: List<Area>) {
        fun invalid(message: String): Nothing = throw BackgroundLocationError.InvalidInput(message)
        if (areas.size > LIMIT) invalid("Android watches $LIMIT areas, not ${areas.size}.")
        if (areas.distinctBy { it.id }.size < areas.size) invalid("Two areas have the same id.")
        areas.firstOrNull { it.id.isEmpty() || it.id.length > MAX_ID }?.let {
            invalid("An id has 1 to $MAX_ID characters, not ${it.id.length}.")
        }
        areas.firstOrNull {
            // Android takes the radius as a `Float`, where a very small one is 0 and a huge one infinite.
            val radius = it.radius.toFloat()
            !(
                it.latitude in -90.0..90.0 && it.longitude in -180.0..180.0 && radius > 0 &&
                    radius.isFinite()
                )
        }?.let { invalid("The area ${it.id} is not on the map.") }
    }

    override suspend fun areas(): List<Area> = Areas.stored(context)

    override fun crossed(): Flow<AreaCrossing> = Areas.crossed.flow

    private companion object {
        const val COARSE = Manifest.permission.ACCESS_COARSE_LOCATION
        const val FINE = Manifest.permission.ACCESS_FINE_LOCATION
        const val ALWAYS = Manifest.permission.ACCESS_BACKGROUND_LOCATION
        const val LIMIT = 100
        const val MAX_ID = 100

        /** Before Android 10, the location while in use is the location always. */
        val hasAlways = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
    }
}
