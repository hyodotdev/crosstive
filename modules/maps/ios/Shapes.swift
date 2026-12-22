import CrosstiveRuntime
import MapKit

/// A line, an area, or a circle of the app: how it looks, and whether a tap hits it.
struct Shape {
    enum Source: Equatable {
        case line(MapLine)
        case area(MapArea)
        case circle(MapCircle)
    }

    let id: String
    let overlay: any MKOverlay
    let renderer: MKOverlayPathRenderer
    /// What it was made from, to tell whether it changed.
    let source: Source
    private let width: CGFloat

    init(_ line: MapLine) {
        let points = line.points.coordinates
        let overlay = MKPolyline(coordinates: points, count: points.count)
        id = line.id
        self.overlay = overlay
        source = .line(line)
        width = line.width ?? 4
        renderer = MKPolylineRenderer(polyline: overlay)
        renderer.strokeColor = line.color.flatMap { UIColor(hex: $0) } ?? .systemBlue
        renderer.lineWidth = width
        renderer.lineCap = .round
        renderer.lineJoin = .round
    }

    init(_ area: MapArea) {
        let points = area.points.coordinates
        let overlay = MKPolygon(coordinates: points, count: points.count)
        self.init(
            id: area.id, source: .area(area), overlay: overlay,
            renderer: MKPolygonRenderer(polygon: overlay),
            color: area.color, edgeColor: area.edgeColor, edgeWidth: area.edgeWidth)
    }

    init?(_ circle: MapCircle) {
        let center = CLLocationCoordinate2D(
            latitude: circle.latitude, longitude: circle.longitude)
        guard CLLocationCoordinate2DIsValid(center) else { return nil }
        let overlay = MKCircle(center: center, radius: circle.radius)
        self.init(
            id: circle.id, source: .circle(circle), overlay: overlay,
            renderer: MKCircleRenderer(circle: overlay),
            color: circle.color, edgeColor: circle.edgeColor, edgeWidth: circle.edgeWidth)
    }

    private init(
        id: String, source: Source, overlay: any MKOverlay, renderer: MKOverlayPathRenderer,
        color: String?, edgeColor: String?, edgeWidth: Double?
    ) {
        self.id = id
        self.source = source
        self.overlay = overlay
        self.renderer = renderer
        width = 0
        renderer.fillColor =
            color.flatMap { UIColor(hex: $0) } ?? .systemBlue.withAlphaComponent(0.2)
        renderer.strokeColor = edgeColor.flatMap { UIColor(hex: $0) } ?? .systemBlue
        renderer.lineWidth = edgeWidth ?? 2
        if edgeWidth == 0 { renderer.strokeColor = nil }
    }

    /// Whether a finger on `point` touches it, where a point of the screen is
    /// `scale` map points wide.
    @MainActor
    func contains(_ point: MKMapPoint, scale: Double) -> Bool {
        guard let path = renderer.path else { return false }
        let place = renderer.point(for: point)
        guard overlay is MKPolyline else { return path.contains(place) }
        // A finger is wider than most lines.
        let reach = max(width, 24) * scale
        return path.copy(
            strokingWithWidth: reach, lineCap: .round, lineJoin: .round, miterLimit: 0
        ).contains(place)
    }
}
