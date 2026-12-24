package io.github.hyodotdev.crosstive.maps

import android.content.Context
import android.graphics.PointF
import android.graphics.RectF
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.maplibre.android.geometry.LatLng
import org.maplibre.android.maps.MapLibreMap
import org.maplibre.android.maps.MapView as DrawnMap
import org.maplibre.android.maps.Style
import org.maplibre.android.style.expressions.Expression
import org.maplibre.android.style.expressions.Expression.accumulated
import org.maplibre.android.style.expressions.Expression.coalesce
import org.maplibre.android.style.expressions.Expression.concat
import org.maplibre.android.style.expressions.Expression.get
import org.maplibre.android.style.expressions.Expression.has
import org.maplibre.android.style.expressions.Expression.literal
import org.maplibre.android.style.expressions.Expression.not
import org.maplibre.android.style.expressions.Expression.toColor
import org.maplibre.android.style.layers.FillLayer
import org.maplibre.android.style.layers.Layer
import org.maplibre.android.style.layers.LineLayer
import org.maplibre.android.style.layers.Property
import org.maplibre.android.style.layers.PropertyFactory.fillColor
import org.maplibre.android.style.layers.PropertyFactory.fillSortKey
import org.maplibre.android.style.layers.PropertyFactory.iconAllowOverlap
import org.maplibre.android.style.layers.PropertyFactory.iconIgnorePlacement
import org.maplibre.android.style.layers.PropertyFactory.iconImage
import org.maplibre.android.style.layers.PropertyFactory.lineCap
import org.maplibre.android.style.layers.PropertyFactory.lineColor
import org.maplibre.android.style.layers.PropertyFactory.lineJoin
import org.maplibre.android.style.layers.PropertyFactory.lineSortKey
import org.maplibre.android.style.layers.PropertyFactory.lineWidth
import org.maplibre.android.style.layers.SymbolLayer
import org.maplibre.android.style.sources.GeoJsonOptions
import org.maplibre.android.style.sources.GeoJsonSource
import org.maplibre.geojson.Feature
import org.maplibre.geojson.FeatureCollection
import org.maplibre.geojson.Geometry
import org.maplibre.geojson.LineString
import org.maplibre.geojson.Point
import org.maplibre.geojson.Polygon

/** The points MapLibre can draw. */
internal fun List<MapPoint>.onGlobe() = filter { isPlace(it.latitude, it.longitude) }

/** The markers and shapes of the app in one [style] of the map. */
internal class Overlays(
    context: Context,
    private val drawn: DrawnMap,
    private val style: Style,
    private val dark: Boolean
) {
    private val artist = MarkerArtist(context, dark)
    private val scope = CoroutineScope(Crosstive.scope.coroutineContext + SupervisorJob() + Dispatchers.Main)
    private val density = context.resources.displayMetrics.density

    private var props: MapViewProps? = null
    private var markers = LinkedHashMap<String, MapMarker>()

    /** The marker of each picture the map draws, by the name of the picture. */
    private var looks = mapOf<String, MapMarker>()

    private val missing = DrawnMap.OnStyleImageMissingListener(::draw)

    init {
        drawn.addOnStyleImageMissingListener(missing)
        // Over all but the names on the map. Some styles draw a few names early.
        val names = style.layers.takeLastWhile { it is SymbolLayer }.firstOrNull()?.id

        fun add(layer: Layer) {
            if (names == null) style.addLayer(layer) else style.addLayerBelow(layer, names)
        }
        style.addSource(GeoJsonSource(AREAS))
        style.addSource(GeoJsonSource(LINES))
        add(
            FillLayer(FILLS, AREAS)
                .withProperties(fillColor(toColor(get("color"))), fillSortKey(get("order")))
        )
        add(line(EDGES, AREAS))
        add(line(LINES, LINES))
    }

    private fun line(id: String, source: String) = LineLayer(id, source).withProperties(
        lineColor(toColor(get("edge"))),
        lineWidth(get("width")),
        lineSortKey(get("order")),
        lineCap(Property.LINE_CAP_ROUND),
        lineJoin(Property.LINE_JOIN_ROUND)
    )

    /** Ends what this waits for. The style takes the rest with it. */
    fun close() {
        drawn.removeOnStyleImageMissingListener(missing)
        scope.cancel()
    }

    fun show(props: MapViewProps) {
        val old = this.props
        this.props = props
        if (old == null || old.areas != props.areas || old.circles != props.circles) {
            set(AREAS, areas(props))
        }
        if (old == null || old.lines != props.lines) set(LINES, lines(props))
        val regroups = old == null || old.groupsMarkers != props.groupsMarkers
        if (regroups) addMarkers(props.groupsMarkers ?: false)
        // A marker the user dragged stays until the app passes others.
        if (regroups || old.markers != props.markers) {
            markers = props.markers.orEmpty()
                .filter { isPlace(it.latitude, it.longitude) }
                .associateByTo(LinkedHashMap()) { it.id }
            setMarkers()
        }
    }

    /** Shows [marker] at its new place. */
    fun drag(marker: MapMarker) {
        if (markers.replace(marker.id, marker) != null) setMarkers()
    }

    // region Markers

    private fun addMarkers(grouped: Boolean) {
        style.removeLayer(GROUPS)
        style.removeLayer(MARKERS)
        style.removeSource(MARKERS)
        val color = get("color")
        val options = GeoJsonOptions()
            .withCluster(grouped)
            .withClusterRadius(48)
            // A group has the color of its first marker.
            .withClusterProperty("color", coalesce(accumulated(), color), color)
        style.addSource(GeoJsonSource(MARKERS, options))
        val isGroup = has("point_count")
        style.addLayer(symbols(MARKERS, get("look")).withFilter(not(isGroup)))
        val count = Expression.toString(get("point_count"))
        style.addLayer(
            symbols(GROUPS, concat(literal(GROUP), color, literal(" "), count)).withFilter(isGroup)
        )
    }

    private fun symbols(id: String, picture: Expression) = SymbolLayer(id, MARKERS).withProperties(
        iconImage(picture),
        iconAllowOverlap(true),
        iconIgnorePlacement(true)
    )

    private fun setMarkers() {
        looks = markers.values.associateBy(::look)
        set(
            MARKERS,
            markers.values.map { marker ->
                Feature.fromGeometry(Point.fromLngLat(marker.longitude, marker.latitude)).apply {
                    addStringProperty("id", marker.id)
                    addStringProperty("look", look(marker))
                    addStringProperty("color", marker.color.orEmpty())
                }
            }
        )
    }

    /**
     * The name of the marker's picture; markers that look the same share one. MapLibre keeps the
     * pictures of the last style, so the name says whether it is for a dark one.
     */
    private fun look(marker: MapMarker) =
        listOf(MARKER, dark, marker.color, marker.imageUri, marker.imageWidth, marker.title).joinToString(
            "\n"
        )

    /** The map needs the picture [name] for the first time. */
    private fun draw(name: String) {
        if (name.startsWith(GROUP)) {
            val (color, count) = name.removePrefix(GROUP).split(' ')
            return style.addImage(name, artist.group(count, color))
        }
        val marker = looks[name] ?: return
        style.addImage(name, artist.marker(marker, null))
        if (marker.imageUri == null) return
        scope.launch {
            val picture = artist.load(marker) ?: return@launch
            style.addImage(name, artist.marker(marker, picture))
        }
    }

    /** The marker a finger at [point] touches. */
    fun markerAt(map: MapLibreMap, point: PointF): MapMarker? {
        val near = around(point, 24 * density)
        return map.queryRenderedFeatures(near, MARKERS)
            .mapNotNull { markers[it.getStringProperty("id")] }
            .map { it to map.projection.toScreenLocation(LatLng(it.latitude, it.longitude)) }
            .filter { (marker, at) -> artist.touches(marker, point.x - at.x, point.y - at.y) }
            .minByOrNull { (_, at) -> hypot(point.x - at.x, point.y - at.y) }
            ?.first
    }

    /** The middle of the group a finger at [point] touches, and the zoom that splits it. */
    fun groupAt(map: MapLibreMap, point: PointF): Pair<LatLng, Double>? {
        val group = map.queryRenderedFeatures(point, GROUPS).firstOrNull() ?: return null
        val middle = group.geometry() as? Point ?: return null
        val source = style.getSourceAs<GeoJsonSource>(MARKERS) ?: return null
        return LatLng(middle.latitude(), middle.longitude()) to source.getClusterExpansionZoom(group) + 0.5
    }

    // endregion
    // region Shapes

    /** The id of the shape a finger at [point] touches, the one on top. */
    fun shapeAt(map: MapLibreMap, point: PointF): String? {
        // A finger is wider than most lines.
        val line = map.queryRenderedFeatures(around(point, 12 * density), LINES)
        val touched = line.ifEmpty { map.queryRenderedFeatures(point, FILLS) }
        return touched.maxByOrNull { it.getNumberProperty("order").toInt() }?.getStringProperty("id")
    }

    private fun lines(props: MapViewProps) = props.lines.orEmpty()
        .map { it.copy(points = it.points.onGlobe()) }
        .filter { it.points.size > 1 }
        .mapIndexed { order, line ->
            shape(
                LineString.fromLngLats(line.points.map { Point.fromLngLat(it.longitude, it.latitude) }),
                line.id,
                order,
                null,
                line.color,
                line.width ?: 4.0
            )
        }

    private fun areas(props: MapViewProps): List<Feature> {
        val areas = props.areas.orEmpty()
            .map { it.copy(points = it.points.onGlobe()) }
            .filter { it.points.size > 2 }
        val circles = props.circles.orEmpty().filter { isPlace(it.latitude, it.longitude) }
        return areas.mapIndexed { order, area ->
            shape(ring(area.points), area.id, order, area.color, area.edgeColor, area.edgeWidth ?: 2.0)
        } + circles.mapIndexed { order, circle ->
            shape(
                ring(outline(circle)),
                circle.id,
                areas.size + order,
                circle.color,
                circle.edgeColor,
                circle.edgeWidth ?: 2.0
            )
        }
    }

    private fun shape(
        geometry: Geometry,
        id: String,
        order: Int,
        color: String?,
        edge: String?,
        width: Double
    ): Feature = Feature.fromGeometry(geometry).apply {
        addStringProperty("id", id)
        addNumberProperty("order", order)
        addStringProperty("color", css(color, LIGHT_BLUE))
        // A line without a width would still be a pixel wide.
        addStringProperty("edge", css(if (width > 0) edge else CLEAR, BLUE))
        addNumberProperty("width", width)
    }

    private fun ring(points: List<MapPoint>): Polygon {
        val corners = points.map { Point.fromLngLat(it.longitude, it.latitude) }
        return Polygon.fromLngLats(listOf(corners + corners.first()))
    }

    /** The points around a circle on the globe. */
    private fun outline(circle: MapCircle): List<MapPoint> {
        val latitude = Math.toRadians(circle.latitude)
        val reach = circle.radius / EARTH_RADIUS
        return List(96) { step ->
            val angle = 2 * Math.PI * step / 96
            val at = asin(sin(latitude) * cos(reach) + cos(latitude) * sin(reach) * cos(angle))
            val east = atan2(sin(angle) * sin(reach) * cos(latitude), cos(reach) - sin(latitude) * sin(at))
            MapPoint(Math.toDegrees(at), circle.longitude + Math.toDegrees(east))
        }
    }

    /** A color as the map's styles write it. */
    private fun css(color: String?, fallback: String): String {
        val value = parseColor(color) ?: checkNotNull(parseColor(fallback))
        val opacity = (value ushr 24) / 255.0
        return "rgba(${value shr 16 and 255},${value shr 8 and 255},${value and 255},$opacity)"
    }

    // endregion

    private fun set(source: String, features: List<Feature>) {
        style.getSourceAs<GeoJsonSource>(source)?.setGeoJson(FeatureCollection.fromFeatures(features))
    }

    private fun around(point: PointF, reach: Float) =
        RectF(point.x - reach, point.y - reach, point.x + reach, point.y + reach)

    private companion object {
        const val AREAS = "crosstive-areas"
        const val FILLS = "crosstive-fills"
        const val EDGES = "crosstive-edges"
        const val LINES = "crosstive-lines"
        const val MARKERS = "crosstive-markers"
        const val GROUPS = "crosstive-groups"

        /** What the names of the pictures begin with. */
        const val MARKER = "crosstive-marker"
        const val GROUP = "crosstive-group-"

        const val BLUE = "#007aff"
        const val LIGHT_BLUE = "#007aff33"
        const val CLEAR = "#00000000"
        const val EARTH_RADIUS = 6_371_008.8
    }
}
