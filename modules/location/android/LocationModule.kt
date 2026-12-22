package io.github.hyodotdev.crosstive.location

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Geocoder
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import io.github.hyodotdev.crosstive.Crosstive
import java.io.IOException
import java.util.Locale
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Location module. */
class LocationModule : LocationSpec {
    private val context get() = Crosstive.applicationContext
    private val manager get() = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager

    override suspend fun requestPermission(): LocationAccess =
        if (Crosstive.requestPermissions(Manifest.permission.ACCESS_COARSE_LOCATION)) {
            LocationAccess.GRANTED
        } else {
            LocationAccess.DENIED
        }

    override suspend fun servicesEnabled(): Boolean = LocationManagerCompat.isLocationEnabled(manager)

    // The check is the first line; lint does not follow it.
    @SuppressLint("MissingPermission")
    override suspend fun current(): Position {
        val permission = Manifest.permission.ACCESS_COARSE_LOCATION
        if (context.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            throw LocationError.PermissionDenied()
        }
        val provider = provider() ?: throw LocationError.Unavailable()
        val location = suspendCancellableCoroutine<android.location.Location?> { continuation ->
            val signal = CancellationSignal()
            continuation.invokeOnCancellation { signal.cancel() }
            // Answers with nothing after the system's own timeout of half a minute.
            LocationManagerCompat.getCurrentLocation(
                manager,
                provider,
                signal,
                ContextCompat.getMainExecutor(context)
            ) {
                continuation.resume(it)
            }
        } ?: throw LocationError.Unavailable()
        return Position(location.latitude, location.longitude, location.accuracy.toDouble())
    }

    /** The system's best source that an app with the approximate permission may use. */
    private fun provider(): String? {
        val enabled = manager.getProviders(true)
        val usable = buildList {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) add(LocationManager.FUSED_PROVIDER)
            add(LocationManager.NETWORK_PROVIDER)
        }
        return usable.firstOrNull(enabled::contains)
    }

    override suspend fun address(latitude: Double, longitude: Double): Address? =
        withContext(Dispatchers.IO) {
            if (!Geocoder.isPresent()) throw LocationError.Failed("This device has no address lookup.")
            val found = try {
                // The call that replaces it needs Android 13, and this thread may wait.
                @Suppress("DEPRECATION")
                Geocoder(context, Locale.getDefault()).getFromLocation(latitude, longitude, 1)
            } catch (_: IOException) {
                throw LocationError.Network()
            } catch (error: IllegalArgumentException) {
                throw LocationError.Failed(error.toString())
            }
            found?.firstOrNull()?.run {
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
        }
}
