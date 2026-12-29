package io.github.hyodotdev.crosstive.maps

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.PointF
import android.view.HapticFeedbackConstants
import android.view.MotionEvent
import android.widget.FrameLayout
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.findViewTreeLifecycleOwner
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.math.min
import org.maplibre.android.MapLibre
import org.maplibre.android.camera.CameraPosition
import org.maplibre.android.camera.CameraUpdateFactory
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.geometry.LatLngBounds
import org.maplibre.android.location.LocationComponentActivationOptions
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapLibreMap.OnCameraMoveStartedListener.REASON_API_GESTURE
import org.maplibre.android.maps.MapLibreMapOptions
import org.maplibre.android.maps.Style

/** A map of OpenStreetMap, drawn by MapLibre, with what the app puts on it. */
@SuppressLint("ViewConstructor")
class MapView(context: Context) :
    FrameLayout(context),
    MapViewSpec,
    DefaultLifecycleObserver {
    override var events = MapViewEvents()

    private var props: MapViewProps? = null
    private var lifecycle: Lifecycle? = null

    /** Holds native memory, so it exists only while this is on a window. */
    private var drawn: org.maplibre.android.maps.MapView? = null
    private var map: MapLibreMap? = null
    private var overlays: Overlays? = null
    private var styleUrl: String? = null

    /** Where the map was when it left its window. */
    private var camera: CameraPosition? = null
    private var isLoaded = false
    private var byUser = false

    /** Commands from before the map was there. */
    private val waiting = mutableListOf<(MapLibreMap) -> Unit>()

    /** The marker under the user's finger, and how far the finger is from its place. */
    private var dragged: MapMarker? = null
    private var grip = PointF()

    private val density = resources.displayMetrics.density

    override fun update(props: MapViewProps) {
        val isFirst = this.props == null
        this.props = props
        // The view can be on its window, and even have its map, before its first props.
        if (isFirst) camera = props.initialCamera?.takeIf { it.isValid }?.position()
        map?.let { map ->
            if (isFirst) camera?.let { map.cameraPosition = it }
            show(map, props)
        }
    }

    // region Window and activity

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        MapLibre.getInstance(context.applicationContext)
        // Unlike the current activity, it is there under a permission prompt too.
        val owner = findViewTreeLifecycleOwner()
        val activity = Crosstive.currentActivity ?: owner as? Activity
        // The dialog with the sources of the map needs an activity. A texture scrolls and clips with the app's views.
        val drawn = org.maplibre.android.maps.MapView(
            activity ?: context,
            MapLibreMapOptions.createFromAttributes(context)
                .textureMode(true)
                .logoEnabled(false)
                .attributionMargins(IntArray(4) { (8 * density).toInt() })
        )
        this.drawn = drawn
        addView(drawn, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        drawn.onCreate(null)
        drawn.addOnDidFailLoadingMapListener { events.failed(MapFailure(it.orEmpty())) }
        drawn.getMapAsync { map -> if (this.drawn === drawn) begin(map) }
        val lifecycle = (owner ?: activity as? LifecycleOwner)?.lifecycle
        this.lifecycle = lifecycle
        if (lifecycle == null) {
            drawn.onStart()
            drawn.onResume()
        } else {
            // Calls the methods below up to the state the activity is in.
            lifecycle.addObserver(this)
        }
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        val lifecycle = lifecycle
        lifecycle?.removeObserver(this)
        val drawn = drawn ?: return
        camera = map?.cameraPosition ?: camera
        overlays?.close()
        if (lifecycle == null || lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) drawn.onPause()
        if (lifecycle == null || lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) drawn.onStop()
        drawn.onDestroy()
        removeView(drawn)
        this.drawn = null
        this.lifecycle = null
        map = null
        overlays = null
        styleUrl = null
        dragged = null
    }

    override fun onStart(owner: LifecycleOwner) {
        drawn?.onStart()
    }

    override fun onResume(owner: LifecycleOwner) {
        drawn?.onResume()
        // The user may have allowed the location in the settings.
        map?.let(::showUser)
    }

    override fun onPause(owner: LifecycleOwner) {
        drawn?.onPause()
    }

    override fun onStop(owner: LifecycleOwner) {
        drawn?.onStop()
    }

    override fun onConfigurationChanged(newConfig: Configuration?) {
        super.onConfigurationChanged(newConfig)
        map?.let { map -> props?.let { showStyle(map, it) } }
    }

    // endregion

    private fun begin(map: MapLibreMap) {
        this.map = map
        map.cameraPosition = camera ?: CameraPosition.Builder().target(LatLng(0.0, 0.0)).zoom(0.0).build()
        map.addOnCameraMoveStartedListener { byUser = it == REASON_API_GESTURE }
        map.addOnCameraIdleListener { if (isLoaded) events.moved(region(map)) }
        map.addOnMapClickListener {
            pressed(map, it)
            true
        }
        map.addOnMapLongClickListener {
            held(map, it)
            true
        }
        props?.let { show(map, it) }
    }

    private fun show(map: MapLibreMap, props: MapViewProps) {
        map.uiSettings.apply {
            isScrollGesturesEnabled = props.scrolls ?: true
            isZoomGesturesEnabled = props.zooms ?: true
            isRotateGesturesEnabled = props.rotates ?: true
            isTiltGesturesEnabled = props.tilts ?: true
        }
        showStyle(map, props)
        overlays?.show(props)
        showUser(map)
    }

    private fun showStyle(map: MapLibreMap, props: MapViewProps) {
        val dark = props.dark ?: Crosstive.isDark(context)
        val url = props.styleUrl ?: "https://tiles.openfreemap.org/styles/${if (dark) "dark" else "liberty"}"
        if (url == styleUrl) return
        styleUrl = url
        overlays?.close()
        overlays = null
        map.setStyle(Style.Builder().fromUri(url))
        // `setStyle` drops its own callback when a load fails, and the style can still come later.
        map.getStyle { style ->
            val drawn = drawn
            // Every style asked for before this one waits too, and hears of it.
            if (drawn == null || url != styleUrl || this.overlays != null) return@getStyle
            val overlays = Overlays(context, drawn, style, dark)
            this.overlays = overlays
            this.props?.let(overlays::show)
            showUser(map)
            if (!isLoaded) {
                isLoaded = true
                events.loaded()
            }
            waiting.forEach { it(map) }
            waiting.clear()
        }
    }

    @SuppressLint("MissingPermission")
    private fun showUser(map: MapLibreMap) {
        val style = map.style ?: return
        val allowed = LOCATION.any { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
        val shows = props?.showsUser == true && allowed
        val dot = map.locationComponent
        if (!shows && !dot.isLocationComponentActivated) return
        if (!dot.isLocationComponentActivated) {
            dot.activateLocationComponent(LocationComponentActivationOptions.builder(context, style).build())
        }
        dot.isLocationComponentEnabled = shows
    }

    // region Moving

    override fun moveTo(camera: MapCamera, durationMs: Double?) = whenLoaded { map ->
        if (camera.isValid) move(map, camera.position(), durationMs)
    }

    override fun showPoints(points: List<MapPoint>, padding: Double?, durationMs: Double?) =
        whenLoaded { map ->
            val bounds = points.bounds() ?: return@whenLoaded
            val inset = min((padding ?: 48.0) * density, min(width, height) / 3.0).toInt()
            val fitted = map.getCameraForLatLngBounds(bounds, IntArray(4) { inset }) ?: return@whenLoaded
            // One point, or a few on one spot, show as much as zoom 16.
            val closest = min(fitted.zoom, 15.0)
            move(map, CameraPosition.Builder(fitted).zoom(closest).build(), durationMs)
        }

    private fun whenLoaded(run: (MapLibreMap) -> Unit) {
        val map = map
        if (map == null || overlays == null) waiting.add(run) else run(map)
    }

    private fun move(map: MapLibreMap, to: CameraPosition, durationMs: Double?) {
        val update = CameraUpdateFactory.newCameraPosition(to)
        val time = (durationMs ?: 500.0).toInt()
        if (time > 0) map.animateCamera(update, time) else map.moveCamera(update)
    }

    private fun region(map: MapLibreMap): MapRegion {
        val camera = map.cameraPosition
        val center = camera.target ?: LatLng()
        val shown = map.projection.visibleRegion.latLngBounds
        val whole = shown.longitudeSpan >= 360
        return MapRegion(
            latitude = center.latitude,
            longitude = longitude(center.longitude),
            zoom = camera.zoom + 1,
            heading = camera.bearing,
            tilt = camera.tilt,
            north = shown.latitudeNorth,
            south = shown.latitudeSouth,
            east = if (whole) 180.0 else longitude(shown.longitudeEast),
            west = if (whole) -180.0 else longitude(shown.longitudeWest),
            byUser = byUser
        )
    }

    // endregion
    // region Touches

    private fun pressed(map: MapLibreMap, place: LatLng) {
        val overlays = overlays ?: return
        val point = map.projection.toScreenLocation(place)
        overlays.markerAt(map, point)?.let { return events.markerPressed(MapItem(it.id)) }
        overlays.groupAt(map, point)?.let { (middle, zoom) ->
            return map.animateCamera(CameraUpdateFactory.newLatLngZoom(middle, zoom), 500)
        }
        overlays.shapeAt(map, point)?.let { return events.shapePressed(MapItem(it)) }
        events.pressed(MapPoint(place.latitude, longitude(place.longitude)))
    }

    private fun held(map: MapLibreMap, place: LatLng) {
        val point = map.projection.toScreenLocation(place)
        val marker = overlays?.markerAt(map, point)
        when {
            marker == null -> events.longPressed(MapPoint(place.latitude, longitude(place.longitude)))

            marker.draggable == true -> {
                val at = map.projection.toScreenLocation(LatLng(marker.latitude, marker.longitude))
                grip = PointF(at.x - point.x, at.y - point.y)
                dragged = marker
                performHapticFeedback(HapticFeedbackConstants.LONG_PRESS)
            }
        }
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_DOWN) {
            dragged = null
            // A list around the map scrolls only when the map does not.
            if (props?.scrolls != false) parent?.requestDisallowInterceptTouchEvent(true)
        }
        val marker = dragged ?: return super.dispatchTouchEvent(event)
        val map = map ?: return true
        val to = map.projection.fromScreenLocation(PointF(event.x + grip.x, event.y + grip.y))
        val moved = marker.copy(latitude = to.latitude, longitude = longitude(to.longitude))
        when (event.actionMasked) {
            MotionEvent.ACTION_MOVE -> overlays?.drag(moved)

            MotionEvent.ACTION_UP -> {
                release(event)
                overlays?.drag(moved)
                events.markerMoved(MapMarkerMove(moved.id, moved.latitude, moved.longitude))
            }

            MotionEvent.ACTION_CANCEL -> {
                release(event)
                overlays?.drag(marker)
            }
        }
        return true
    }

    /** Ends the drag, and the touch the map saw begin. */
    private fun release(event: MotionEvent) {
        dragged = null
        val end = MotionEvent.obtain(event)
        end.action = MotionEvent.ACTION_CANCEL
        super.dispatchTouchEvent(end)
        end.recycle()
    }

    // endregion

    private companion object {
        val LOCATION = listOf(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION
        )

        val MapCamera.isValid get() = isPlace(latitude, longitude) && zoom.isFinite()

        /** MapLibre's world at zoom 0 is 512 points wide, and the module's 256. */
        fun MapCamera.position(): CameraPosition = CameraPosition.Builder()
            .target(LatLng(latitude, longitude))
            .zoom((zoom - 1).coerceAtLeast(0.0))
            .bearing(heading ?: 0.0)
            .tilt((tilt ?: 0.0).coerceIn(0.0, 60.0))
            .build()

        /** [value] between -180 and 180. */
        fun longitude(value: Double): Double = LatLng(0.0, value).wrap().longitude

        /** The smallest box around the points, which may cross the date line. */
        fun List<MapPoint>.bounds(): LatLngBounds? {
            val points = onGlobe()
            if (points.isEmpty()) return null
            val sorted = points.map { it.longitude }.sorted()
            // The widest gap between two neighbors is outside the box.
            val after = sorted.indices.maxBy { index ->
                if (index == 0) sorted.first() + 360 - sorted.last() else sorted[index] - sorted[index - 1]
            }
            val west = sorted[after]
            val east = if (after == 0) sorted.last() else sorted[after - 1] + 360
            return LatLngBounds.from(points.maxOf { it.latitude }, east, points.minOf { it.latitude }, west)
        }
    }
}
