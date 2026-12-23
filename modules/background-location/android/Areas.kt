package io.github.hyodotdev.crosstive.backgroundlocation

import android.Manifest
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import androidx.core.content.edit
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationServices
import com.google.android.gms.tasks.Task
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.coroutines.resume
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import org.json.JSONArray

/**
 * The watched areas, in a file for the next restart. Google Play services watches
 * them, and Android's own alerts do where it cannot: in the background those look
 * only every half an hour.
 */
internal object Areas {
    /** Keeps the crossings from before JavaScript listens. */
    val crossed = Broadcast<AreaCrossing>(waits = true)

    private val changes = Mutex()

    private fun preferences(context: Context) =
        context.getSharedPreferences("crosstive.background-location.areas", Context.MODE_PRIVATE)

    fun stored(context: Context): List<Area> = preferences(context).all.map { (id, circle) ->
        val (latitude, longitude, radius) = JSONArray(circle as String).let { list ->
            List(3, list::getDouble)
        }
        Area(id, latitude, longitude, radius)
    }.sortedBy { it.id }

    suspend fun watch(context: Context, areas: List<Area>) = changes.withLock {
        val before = stored(context)
        preferences(context).edit {
            clear()
            for (area in areas) {
                putString(area.id, JSONArray(listOf(area.latitude, area.longitude, area.radius)).toString())
            }
        }
        val isLost = isLost(context, before)
        forget(context, before.map { it.id } - areas.map { it.id }.toSet())
        // One that stays keeps its state, so it is not reported again.
        add(context, if (isLost) areas else areas - before.toSet())
    }

    /** After a restart, which neither kind of watch survives. */
    suspend fun resume(context: Context, onlyIfLost: Boolean = false) = changes.withLock {
        val areas = stored(context)
        if (!onlyIfLost || isLost(context, areas)) add(context, areas)
    }

    /**
     * Whether Android forgot whom to tell, as it does when the user stops the app in the settings.
     * It keeps the intent of the geofences or those of the alerts, whichever watches.
     */
    private fun isLost(context: Context, areas: List<Area>): Boolean {
        val intents = listOf(geofencesIntent(context)) + areas.map { alertIntent(context, it.id) }
        return intents.none {
            PendingIntent.getBroadcast(context, 0, it, PendingIntent.FLAG_NO_CREATE or MUTABLE) != null
        }
    }

    @SuppressLint("MissingPermission")
    private suspend fun add(context: Context, areas: List<Area>) {
        if (areas.isEmpty() || !context.isAllowed(Manifest.permission.ACCESS_FINE_LOCATION)) return
        for (area in areas) removeAlert(context, area.id)
        val request = GeofencingRequest.Builder()
            .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER)
            .addGeofences(areas.map { it.toGeofence() })
            .build()
        val client = LocationServices.getGeofencingClient(context)
        // Fails without Google Play services, and without the location of the networks nearby.
        if (client.addGeofences(request, geofences(context)).succeeds()) return
        val manager = context.getSystemService(LocationManager::class.java)
        for (area in areas) {
            manager.addProximityAlert(
                area.latitude,
                area.longitude,
                area.radius.toFloat(),
                -1,
                alert(context, area.id)
            )
        }
    }

    private suspend fun forget(context: Context, ids: List<String>) {
        if (ids.isEmpty()) return
        for (id in ids) removeAlert(context, id)
        LocationServices.getGeofencingClient(context).removeGeofences(ids).succeeds()
    }

    private fun removeAlert(context: Context, id: String) {
        val alert = alert(context, id)
        context.getSystemService(LocationManager::class.java).removeProximityAlert(alert)
        alert.cancel()
    }

    private fun Area.toGeofence() = Geofence.Builder()
        .setRequestId(id)
        .setCircularRegion(latitude, longitude, radius.toFloat())
        .setExpirationDuration(Geofence.NEVER_EXPIRE)
        .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER or Geofence.GEOFENCE_TRANSITION_EXIT)
        .build()

    private suspend fun Task<Void>.succeeds(): Boolean = suspendCancellableCoroutine { continuation ->
        addOnCompleteListener { continuation.resume(it.isSuccessful) }
    }

    /** One for all areas, as Google Play services takes only five. */
    private fun geofences(context: Context) = receiver(context, geofencesIntent(context))

    private fun geofencesIntent(context: Context) = Intent(context, AreaReceiver::class.java)

    private fun alert(context: Context, id: String) = receiver(context, alertIntent(context, id))

    /** Android tells the alerts apart by the address of their intent. */
    private fun alertIntent(context: Context, id: String) =
        Intent(context, AreaReceiver::class.java).setData(Uri.fromParts("crosstive-area", id, null))

    private fun receiver(context: Context, intent: Intent): PendingIntent =
        PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or MUTABLE)

    /** The system adds what happened. */
    private val MUTABLE =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
}

/** The device crossed the edge of an area. */
class AreaReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = finishLater {
        val alert = intent.data?.schemeSpecificPart
        val event = if (alert == null) GeofencingEvent.fromIntent(intent) else null
        // Google Play services dropped the areas, because the user turned off what it needs.
        if (event?.hasError() == true) return@finishLater Areas.resume(context)
        val ids = alert?.let(::listOf) ?: event?.triggeringGeofences.orEmpty().map { it.requestId }
        val entered = if (event == null) {
            intent.getBooleanExtra(LocationManager.KEY_PROXIMITY_ENTERING, false)
        } else {
            event.geofenceTransition == Geofence.GEOFENCE_TRANSITION_ENTER
        }
        val time = System.currentTimeMillis().toDouble()
        // An area from before the user cleared the app's data is unknown.
        val known = Areas.stored(context).map { it.id }.intersect(ids.toSet())
        if (known.isEmpty()) return@finishLater
        for (id in known) Areas.crossed.send(AreaCrossing(id, entered, time))
        Crosstive.withJavaScript { Areas.crossed.delivered() }
    }
}

/** The device restarted, or the app was updated. */
class RestartReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = finishLater {
        // The module, which starts with the app, can be faster after a restart.
        Areas.resume(context, onlyIfLost = intent.action == Intent.ACTION_BOOT_COMPLETED)
    }
}

/** Keeps the app awake for [work], for which Android gives a receiver about ten seconds. */
private fun BroadcastReceiver.finishLater(work: suspend () -> Unit) {
    val pending = goAsync()
    Crosstive.scope.launch {
        try {
            withTimeoutOrNull(9_000) { work() }
        } finally {
            pending.finish()
        }
    }
}
