import CrosstiveRuntime
import MapKit

/// A marker of the app on the map.
final class MarkerAnnotation: NSObject, MKAnnotation {
    private(set) var marker: MapMarker
    @objc dynamic var coordinate: CLLocationCoordinate2D

    init(_ marker: MapMarker) {
        self.marker = marker
        coordinate = marker.coordinate
    }

    var title: String? { marker.title }

    /// Whether `next` differs in its place at most, so that the marker can move there.
    func looks(like next: MapMarker) -> Bool {
        var here = next
        here.latitude = marker.latitude
        here.longitude = marker.longitude
        return here == marker
    }

    func move(to next: MapMarker) {
        marker = next
        coordinate = next.coordinate
    }
}

/// The system's pin, with its name.
final class PinView: MKMarkerAnnotationView {
    override init(annotation: (any MKAnnotation)?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        animatesWhenAdded = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func show(_ marker: MapMarker, grouped: Bool) {
        markerTintColor = marker.color.flatMap { UIColor(hex: $0) } ?? .systemRed
        titleVisibility = marker.title == nil ? .hidden : .visible
        clusteringIdentifier = grouped ? "markers" : nil
        // MapKit hides markers that overlap unless each is required.
        displayPriority = grouped ? .defaultHigh : .required
    }
}

/// The picture of a marker, with its name under it.
final class PictureView: MKAnnotationView {
    private let name = UILabel()
    private var loading: Task<Void, Never>?

    override init(annotation: (any MKAnnotation)?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        name.font = .systemFont(ofSize: 11, weight: .semibold)
        name.textAlignment = .center
        // The view has the name already.
        name.isAccessibilityElement = false
        name.layer.shadowOffset = .zero
        name.layer.shadowOpacity = 1
        name.layer.shadowRadius = 1.5
        addSubview(name)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func show(_ marker: MapMarker, grouped: Bool) {
        clusteringIdentifier = grouped ? "markers" : nil
        displayPriority = grouped ? .defaultHigh : .required
        name.text = marker.title
        accessibilityLabel = marker.title
        image = nil
        loading?.cancel()
        guard let url = marker.imageUri.flatMap(URL.init(string:)) else { return }
        let width = max(marker.imageWidth ?? 40, 1)
        loading = Task { [weak self] in
            guard let (data, _) = try? await URLSession.shared.data(from: url),
                let picture = UIImage(data: data), picture.size.width > 0, !Task.isCancelled
            else { return }
            let size = CGSize(
                width: width, height: width * picture.size.height / picture.size.width)
            self?.image = UIGraphicsImageRenderer(size: size).image { _ in
                picture.draw(in: CGRect(origin: .zero, size: size))
            }
            self?.setNeedsLayout()
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        name.layer.shadowColor =
            UIColor.systemBackground.resolvedColor(with: traitCollection).cgColor
        let size = name.intrinsicContentSize
        name.frame = CGRect(
            x: (bounds.width - size.width) / 2, y: bounds.height + 2, width: size.width,
            height: size.height)
    }
}

/// Markers that would overlap, as their number.
final class GroupView: MKMarkerAnnotationView {
    override init(annotation: (any MKAnnotation)?, reuseIdentifier: String?) {
        super.init(annotation: annotation, reuseIdentifier: reuseIdentifier)
        titleVisibility = .hidden
        subtitleVisibility = .hidden
        displayPriority = .required
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func show(_ group: MKClusterAnnotation) {
        glyphText = String(group.memberAnnotations.count)
        let first = group.memberAnnotations.first as? MarkerAnnotation
        markerTintColor = first?.marker.color.flatMap { UIColor(hex: $0) } ?? .systemRed
    }
}

extension MapMarker {
    var coordinate: CLLocationCoordinate2D { .init(latitude: latitude, longitude: longitude) }
}

extension MapPoint {
    var coordinate: CLLocationCoordinate2D { .init(latitude: latitude, longitude: longitude) }
}

extension [MapPoint] {
    /// The points that are on the globe.
    var coordinates: [CLLocationCoordinate2D] {
        map(\.coordinate).filter(CLLocationCoordinate2DIsValid)
    }
}

extension CLLocationCoordinate2D {
    var point: MapPoint { MapPoint(latitude: latitude, longitude: longitude) }
}
