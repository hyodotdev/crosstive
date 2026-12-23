package io.github.hyodotdev.crosstive.location

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Geocoder
import android.location.Location
import android.location.LocationManager
import android.location.LocationRequest
import android.os.Build
import android.os.CancellationSignal
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import io.github.hyodotdev.crosstive.CallOrder
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import io.github.hyodotdev.crosstive.Stops
import java.io.IOException
import java.util.Locale
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** The Kotlin implementation of the Location module. */
class LocationModule : LocationSpec {
    private val context get() = Crosstive.applicationContext
    private val manager get() = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager

    private val tracker by lazy { Tracker(context, manager) }

    /** The calls of [unwatch], for a [watch] that still begins. */
    private val stops = Stops()

    override suspend fun requestPermission(options: LocationPermissionOptions?): LocationAccess {
        if (options?.precise == true) {
            // Android asks for both in one question, where the user may choose the approximate one.
            Crosstive.requestPermissions(COARSE, FINE)
        } else {
            Crosstive.requestPermissions(COARSE)
        }
        return if (isAllowed(COARSE)) LocationAccess.GRANTED else LocationAccess.DENIED
    }

    override suspend fun permission(): LocationAccess = when (Crosstive.permissionAccess(COARSE)) {
        PermissionAccess.GRANTED -> LocationAccess.GRANTED
        PermissionAccess.DENIED -> LocationAccess.DENIED
        PermissionAccess.NOT_ASKED -> LocationAccess.NOT_ASKED
    }

    override suspend fun precise(): Boolean = isAllowed(FINE)

    private fun isAllowed(permission: String) =
        context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    override suspend fun servicesEnabled(): Boolean = LocationManagerCompat.isLocationEnabled(manager)

    override suspend fun current(options: CurrentOptions?): Position {
        val accuracy = options?.accuracy ?: LocationAccuracy.BALANCED
        val location = if (accuracy == LocationAccuracy.HIGH) {
            find(accuracy)
        } else {
            // Without known networks nearby, only the satellites tell.
            withTimeoutOrNull(NETWORK_MILLIS) { find(accuracy) } ?: find(LocationAccuracy.HIGH)
        }
        return location?.toPosition() ?: throw LocationError.Unavailable()
    }

    /** Asks the best source for [accuracy], which gives up after half a minute. */
    // `usableProvider` checks the permission; lint does not follow it.
    @SuppressLint("MissingPermission")
    private suspend fun find(accuracy: LocationAccuracy): Location? {
        val provider = usableProvider(accuracy)
        return suspendCancellableCoroutine { continuation ->
            val signal = CancellationSignal()
            continuation.invokeOnCancellation { signal.cancel() }
            val executor = ContextCompat.getMainExecutor(context)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val request = LocationRequest.Builder(0).setQuality(accuracy.quality).build()
                manager.getCurrentLocation(provider, request, signal, executor, continuation::resume)
            } else {
                LocationManagerCompat.getCurrentLocation(
                    manager,
                    provider,
                    signal,
                    executor,
                    continuation::resume
                )
            }
        }
    }

    override suspend fun lastKnown(): Position? {
        usableProvider(LocationAccuracy.HIGH)
        return newest()?.toPosition()
    }

    override suspend fun watch(options: WatchOptions?) {
        val call = CallOrder.current()
        withContext(Dispatchers.Main) {
            val accuracy = options?.accuracy ?: LocationAccuracy.BALANCED
            val provider = usableProvider(accuracy)
            if (!stops.cameAfter(call)) tracker.watch(provider, accuracy, options?.distance ?: 0.0)
        }
    }

    override fun unwatch() {
        stops.add()
        Crosstive.scope.launch(Dispatchers.Main) { tracker.unwatch() }
    }

    override fun moved(): Flow<Position> = tracker.moved.flow

    override fun lost(): Flow<LocationLoss> = tracker.lost.flow

    override fun turned(): Flow<Heading> = headings(context) { if (isAllowed(COARSE)) newest() else null }

    override fun javaScriptStopped() = unwatch()

    /** The newest position any source has. */
    @SuppressLint("MissingPermission")
    private fun newest(): Location? =
        manager.getProviders(true).filter { isAllowed(FINE) || it != LocationManager.GPS_PROVIDER }
            .mapNotNull(manager::getLastKnownLocation).maxByOrNull { it.time }

    /** The best source that the permission allows and that is turned on. */
    private fun usableProvider(accuracy: LocationAccuracy): String {
        if (!isAllowed(COARSE)) throw LocationError.PermissionDenied()
        val sources = buildList {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(LocationManager.FUSED_PROVIDER)
            if (accuracy != LocationAccuracy.HIGH) add(LocationManager.NETWORK_PROVIDER)
            if (isAllowed(FINE)) add(LocationManager.GPS_PROVIDER)
            add(LocationManager.NETWORK_PROVIDER)
        }
        return sources.firstOrNull(manager.getProviders(true)::contains) ?: throw LocationError.Unavailable()
    }

    override suspend fun find(address: String): List<Coordinates> = geocode { geocoder ->
        @Suppress("DEPRECATION")
        geocoder.getFromLocationName(address, MAX_FOUND)
    }.filter { it.hasLatitude() && it.hasLongitude() }.map { Coordinates(it.latitude, it.longitude) }

    override suspend fun address(latitude: Double, longitude: Double): Address? = geocode { geocoder ->
        @Suppress("DEPRECATION")
        geocoder.getFromLocation(latitude, longitude, 1)
    }.firstOrNull()?.run {
        Address(
            countryCode = countryCode,
            region = adminArea,
            subregion = subAdminArea,
            city = locality,
            district = subLocality,
            street = thoroughfare,
            postalCode = postalCode
        )
    }

    /** The calls that replace these need Android 13, and this thread may wait. */
    private suspend fun geocode(look: (Geocoder) -> List<android.location.Address>?) =
        withContext(Dispatchers.IO) {
            if (!Geocoder.isPresent()) throw LocationError.Failed("This device has no address lookup.")
            try {
                look(Geocoder(context, Locale.getDefault())).orEmpty()
            } catch (_: IOException) {
                throw LocationError.Network()
            } catch (error: IllegalArgumentException) {
                throw LocationError.Failed(error.toString())
            }
        }

    private companion object {
        const val COARSE = Manifest.permission.ACCESS_COARSE_LOCATION
        const val FINE = Manifest.permission.ACCESS_FINE_LOCATION
        const val MAX_FOUND = 5

        /** How long the networks nearby have to tell the position. */
        const val NETWORK_MILLIS = 8_000L
    }
}
