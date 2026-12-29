package io.github.hyodotdev.crosstive.maps

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Whether there is such a place on the globe; MapLibre throws for others. */
internal fun isPlace(latitude: Double, longitude: Double) =
    latitude in -90.0..90.0 && longitude in -180.0..180.0

/** The Kotlin implementation of the Maps module. */
class MapsModule : MapsSpec {
    override suspend fun openDirections(to: MapDestination) = withContext(Dispatchers.Main) {
        if (!isPlace(to.latitude, to.longitude)) {
            throw MapsError.InvalidInput(
                "There is no place at ${to.latitude}, ${to.longitude}."
            )
        }
        val activity = Crosstive.currentActivity ?: throw MapsError.Busy()
        // Google Maps opens this address itself, and a browser shows it without the app.
        val address = Uri.parse("https://www.google.com/maps/dir/").buildUpon()
            .appendQueryParameter("api", "1")
            .appendQueryParameter("destination", "${to.latitude},${to.longitude}")
        when (to.by) {
            TravelMode.DRIVING -> address.appendQueryParameter("travelmode", "driving")
            TravelMode.WALKING -> address.appendQueryParameter("travelmode", "walking")
            TravelMode.TRANSIT -> address.appendQueryParameter("travelmode", "transit")
            null -> Unit
        }
        try {
            activity.startActivity(Intent(Intent.ACTION_VIEW, address.build()))
        } catch (_: ActivityNotFoundException) {
            throw MapsError.Unavailable()
        }
    }
}
