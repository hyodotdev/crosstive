import CrosstiveRuntime
import MapKit

/// Apple's map with what the app puts on it.
final class MapView: UIView, MapViewSpec, MKMapViewDelegate, UIGestureRecognizerDelegate {
    var events = MapViewEvents()

    private let map = MKMapView()
    private var props: MapViewProps?
    private var markers: [String: MarkerAnnotation] = [:]
    private var shapes: [Shape] = []
    /// What the map shows first; it needs the size of the view.
    private var first: MapCamera?
    private var isLoaded = false
    /// Commands from before the view had a size.
    private var waiting: [() -> Void] = []
    private var movedByUser = false
    /// How far the place of the dragged marker is from the finger.
    private var grip = CGVector.zero
    /// Where that marker was before the drag.
    private var origin = CLLocationCoordinate2D()

    init() {
        super.init(frame: .zero)
        map.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        map.delegate = self
        map.register(PinView.self, forAnnotationViewWithReuseIdentifier: "pin")
        map.register(PictureView.self, forAnnotationViewWithReuseIdentifier: "picture")
        map.register(GroupView.self, forAnnotationViewWithReuseIdentifier: "group")
        addSubview(map)

        let double = UITapGestureRecognizer()
        double.numberOfTapsRequired = 2
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
        tap.require(toFail: double)
        let hold = UILongPressGestureRecognizer(target: self, action: #selector(held))
        for recognizer in [double, tap, hold] {
            recognizer.delegate = self
            recognizer.cancelsTouchesInView = false
            map.addGestureRecognizer(recognizer)
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func update(_ props: MapViewProps) {
        let old = self.props
        self.props = props
        if old == nil { first = props.initialCamera }
        map.overrideUserInterfaceStyle =
            props.dark.map { $0 ? .dark : .light } ?? .unspecified
        if old == nil || old?.kindIOS != props.kindIOS { show(props.kindIOS ?? .standard) }
        map.showsUserLocation = props.showsUser ?? false
        map.isScrollEnabled = props.scrolls ?? true
        map.isZoomEnabled = props.zooms ?? true
        map.isRotateEnabled = props.rotates ?? true
        map.isPitchEnabled = props.tilts ?? true
        // A marker the user dragged stays until the app passes others.
        let regroups = old?.groupsMarkers != props.groupsMarkers
        if regroups || old?.markers != props.markers {
            showMarkers(props.markers ?? [], again: regroups)
        }
        showShapes(
            (props.areas ?? []).map(Shape.init) + (props.circles ?? []).compactMap(Shape.init)
                + (props.lines ?? []).map(Shape.init))
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard !isLoaded, bounds.width > 0, bounds.height > 0 else { return }
        map.frame = bounds
        map.layoutIfNeeded()
        if let first = first.flatMap(camera) {
            map.camera = first
        } else {
            map.visibleMapRect = .world
        }
        // After React Native laid out the screen, so a handler can use the ref.
        DispatchQueue.main.async { [weak self] in
            guard let self, !isLoaded else { return }
            isLoaded = true
            events.loaded()
            for run in waiting { run() }
            waiting = []
        }
    }

    // MARK: - Moving

    func moveTo(camera: MapCamera, durationMs: Double?) {
        move(durationMs) { [self] in
            if let camera = self.camera(camera) { map.camera = camera }
        }
    }

    func showPoints(points: [MapPoint], padding: Double?, durationMs: Double?) {
        guard var area = MKMapRect(around: points.coordinates.map(MKMapPoint.init)) else { return }
        move(durationMs) { [self] in
            // One point, or a few on one spot, show as much as zoom 16.
            let least = bounds.width * MKMapSize.world.width / 256 / pow(2, 16)
            let missing = (max(0, least - area.width), max(0, least - area.height))
            area = area.insetBy(dx: -missing.0 / 2, dy: -missing.1 / 2)
            let inset = min(padding ?? 48, bounds.width / 3, bounds.height / 3)
            map.setVisibleMapRect(
                area, edgePadding: .init(top: inset, left: inset, bottom: inset, right: inset),
                animated: false)
        }
    }

    private func move(_ durationMs: Double?, _ change: @escaping () -> Void) {
        guard isLoaded else {
            return waiting.append { [weak self] in self?.move(durationMs, change) }
        }
        let seconds = (durationMs ?? 500) / 1000
        guard seconds > 0 else { return change() }
        UIView.animate(withDuration: seconds, animations: change)
    }

    /// `nil` for a place that is not on the globe, which MapKit does not take.
    private func camera(_ camera: MapCamera) -> MKMapCamera? {
        let center = CLLocationCoordinate2D(latitude: camera.latitude, longitude: camera.longitude)
        guard CLLocationCoordinate2DIsValid(center), camera.zoom.isFinite else { return nil }
        return MKMapCamera(
            lookingAtCenter: center,
            fromDistance: Zoom.distance(
                camera.zoom, latitude: camera.latitude, height: bounds.height),
            pitch: camera.tilt ?? 0, heading: camera.heading ?? 0)
    }

    func mapView(_ mapView: MKMapView, regionWillChangeAnimated animated: Bool) {
        // The recognizers of the user's fingers are on MapKit's own subview.
        movedByUser =
            map.subviews.first?.gestureRecognizers?.contains {
                [.began, .changed, .ended].contains($0.state)
            } ?? false
    }

    func mapView(_ mapView: MKMapView, regionDidChangeAnimated animated: Bool) {
        guard isLoaded else { return }
        let camera = map.camera
        let center = camera.centerCoordinate
        let shown = map.visibleMapRect
        let world = MKMapSize.world.width
        func longitude(_ x: Double) -> Double {
            let inside = (x.truncatingRemainder(dividingBy: world) + world)
                .truncatingRemainder(dividingBy: world)
            return MKMapPoint(x: inside, y: 0).coordinate.longitude
        }
        let whole = shown.width >= world
        events.moved(
            MapRegion(
                latitude: center.latitude, longitude: center.longitude,
                zoom: Zoom.zoom(
                    distance: camera.centerCoordinateDistance, latitude: center.latitude,
                    height: bounds.height),
                heading: camera.heading, tilt: camera.pitch,
                north: MKMapPoint(x: 0, y: shown.minY).coordinate.latitude,
                south: MKMapPoint(x: 0, y: shown.maxY).coordinate.latitude,
                east: whole ? 180 : longitude(shown.maxX),
                west: whole ? -180 : longitude(shown.minX), byUser: movedByUser))
    }

    // MARK: - Touches

    @objc private func tapped(_ recognizer: UITapGestureRecognizer) {
        let place = map.convert(recognizer.location(in: map), toCoordinateFrom: map)
        let scale = map.visibleMapRect.width / max(bounds.width, 1)
        let hit = shapes.last { $0.contains(MKMapPoint(place), scale: scale) }
        if let hit {
            events.shapePressed(MapItem(id: hit.id))
        } else {
            events.pressed(place.point)
        }
    }

    @objc private func held(_ recognizer: UILongPressGestureRecognizer) {
        guard recognizer.state == .began else { return }
        events.longPressed(
            map.convert(recognizer.location(in: map), toCoordinateFrom: map).point)
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer, shouldReceive touch: UITouch
    ) -> Bool {
        if gestureRecognizer.view is MKAnnotationView { return true }
        // A marker, the compass, and Apple's own buttons answer for themselves.
        var view = touch.view
        while let current = view, current !== map {
            if current is MKAnnotationView || current is UIControl { return false }
            view = current.superview
        }
        return true
    }

    func gestureRecognizer(
        _ gestureRecognizer: UIGestureRecognizer,
        shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer
    ) -> Bool { true }

    // MARK: - Markers

    private func showMarkers(_ next: [MapMarker], again: Bool) {
        var gone = again ? [:] : markers
        if again { map.removeAnnotations(Array(markers.values)) }
        var kept: [String: MarkerAnnotation] = [:]
        var new: [MarkerAnnotation] = []
        for marker in next
        where kept[marker.id] == nil && CLLocationCoordinate2DIsValid(marker.coordinate) {
            if let shown = gone[marker.id], shown.looks(like: marker) {
                gone[marker.id] = nil
                shown.move(to: marker)
                kept[marker.id] = shown
            } else {
                let annotation = MarkerAnnotation(marker)
                kept[marker.id] = annotation
                new.append(annotation)
            }
        }
        map.removeAnnotations(Array(gone.values))
        map.addAnnotations(new)
        markers = kept
    }

    func mapView(_ mapView: MKMapView, viewFor annotation: any MKAnnotation) -> MKAnnotationView? {
        let grouped = props?.groupsMarkers ?? false
        if let group = annotation as? MKClusterAnnotation {
            let view = map.dequeueReusableAnnotationView(withIdentifier: "group", for: group)
            (view as? GroupView)?.show(group)
            return view
        }
        guard let marker = annotation as? MarkerAnnotation else { return nil }
        let isPicture = marker.marker.imageUri != nil
        let view = map.dequeueReusableAnnotationView(
            withIdentifier: isPicture ? "picture" : "pin", for: marker)
        (view as? PinView)?.show(marker.marker, grouped: grouped)
        (view as? PictureView)?.show(marker.marker, grouped: grouped)
        view.gestureRecognizers?.forEach(view.removeGestureRecognizer)
        if marker.marker.draggable == true {
            let hold = UILongPressGestureRecognizer(target: self, action: #selector(dragged))
            // Otherwise the map's own recognizers win.
            hold.delegate = self
            view.addGestureRecognizer(hold)
        }
        return view
    }

    func mapView(_ mapView: MKMapView, didSelect view: MKAnnotationView) {
        guard let annotation = view.annotation, !(annotation is MKUserLocation) else { return }
        // So that the next tap on it is reported too.
        map.deselectAnnotation(annotation, animated: false)
        if let marker = annotation as? MarkerAnnotation {
            events.markerPressed(MapItem(id: marker.marker.id))
        } else if let group = annotation as? MKClusterAnnotation {
            showPoints(
                points: group.memberAnnotations.map(\.coordinate.point), padding: 64,
                durationMs: nil)
        }
    }

    /// Moves a marker with `draggable`. MapKit's own dragging needs a marker that stays selected.
    @objc private func dragged(_ recognizer: UILongPressGestureRecognizer) {
        guard let view = recognizer.view as? MKAnnotationView,
            let marker = view.annotation as? MarkerAnnotation
        else { return }
        let finger = recognizer.location(in: map)
        switch recognizer.state {
        case .began:
            origin = marker.coordinate
            let place = map.convert(origin, toPointTo: map)
            grip = CGVector(dx: place.x - finger.x, dy: place.y - finger.y)
            map.isScrollEnabled = false
            UIImpactFeedbackGenerator().impactOccurred()
        case .changed, .ended:
            marker.coordinate = map.convert(
                CGPoint(x: finger.x + grip.dx, y: finger.y + grip.dy), toCoordinateFrom: map)
            guard recognizer.state == .ended else { return }
            map.isScrollEnabled = props?.scrolls ?? true
            events.markerMoved(
                MapMarkerMove(
                    id: marker.marker.id, latitude: marker.coordinate.latitude,
                    longitude: marker.coordinate.longitude))
        default:
            map.isScrollEnabled = props?.scrolls ?? true
            marker.coordinate = origin
        }
    }

    // MARK: - Shapes

    private func showShapes(_ next: [Shape]) {
        guard next.map(\.source) != shapes.map(\.source) else { return }
        map.removeOverlays(shapes.map(\.overlay))
        shapes = next
        map.addOverlays(next.map(\.overlay), level: .aboveRoads)
    }

    func mapView(_ mapView: MKMapView, rendererFor overlay: any MKOverlay) -> MKOverlayRenderer {
        shapes.first { $0.overlay === overlay }?.renderer ?? MKOverlayRenderer(overlay: overlay)
    }

    private func show(_ kind: MapKindIOS) {
        if #available(iOS 16, *) {
            map.preferredConfiguration =
                switch kind {
                case .standard: MKStandardMapConfiguration()
                case .muted: MKStandardMapConfiguration(emphasisStyle: .muted)
                case .satellite: MKImageryMapConfiguration()
                case .hybrid: MKHybridMapConfiguration()
                }
        } else {
            map.mapType =
                switch kind {
                case .standard: .standard
                case .muted: .mutedStandard
                case .satellite: .satellite
                case .hybrid: .hybrid
                }
        }
    }
}

extension MKMapRect {
    /// The smallest box around the points, which may cross the date line.
    fileprivate init?(around points: [MKMapPoint]) {
        let xs = points.map(\.x).sorted()
        let ys = points.map(\.y)
        guard var west = xs.first, var east = xs.last, let top = ys.min(), let bottom = ys.max()
        else { return nil }
        let world = MKMapSize.world.width
        // The widest gap between two neighbors is outside the box.
        var widest = west + world - east
        for (before, after) in zip(xs, xs.dropFirst()) where after - before > widest {
            widest = after - before
            west = after
            east = before + world
        }
        self.init(x: west, y: top, width: east - west, height: bottom - top)
    }
}
