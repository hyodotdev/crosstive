import CoreLocation
import CrosstiveRuntime

#if os(iOS)
    /// The location manager that stays, for `watch` and the heading. Each of them
    /// is one setting of it.
    @MainActor
    final class Tracker: NSObject, CLLocationManagerDelegate {
        nonisolated let moved = Broadcast<Position>()
        nonisolated let lost = Broadcast<LocationLoss>()
        nonisolated let turned = Broadcast<Heading>()

        private lazy var manager = {
            let manager = CLLocationManager()
            manager.delegate = self
            return manager
        }()
        private var isWatching = false
        /// The calls of `unwatch`, for a `watch` that still begins.
        private let stops = Stops()
        private var headingListeners = 0

        nonisolated override init() { super.init() }

        /// Does nothing when the app called `unwatch` after `call`.
        func watch(accuracy: LocationAccuracy, distance: Double, after call: Int) {
            guard !stops.came(after: call) else { return }
            manager.desiredAccuracy = accuracy.meters
            manager.distanceFilter = distance > 0 ? distance : kCLDistanceFilterNone
            isWatching = true
            manager.startUpdatingLocation()
        }

        nonisolated func unwatch() {
            stops.add()
            Task { @MainActor in end() }
        }

        private func end() {
            guard isWatching else { return }
            isWatching = false
            manager.stopUpdatingLocation()
        }

        /// Listens to the compass while someone wants it.
        nonisolated func headings() -> AsyncStream<Heading> {
            let stream = turned.stream()
            return AsyncStream { continuation in
                let relay = Task { @MainActor in
                    self.headingListeners += 1
                    if self.headingListeners == 1 { self.manager.startUpdatingHeading() }
                    for await heading in stream { continuation.yield(heading) }
                    self.headingListeners -= 1
                    if self.headingListeners == 0 { self.manager.stopUpdatingHeading() }
                    continuation.finish()
                }
                continuation.onTermination = { _ in relay.cancel() }
            }
        }

        nonisolated func locationManager(
            _: CLLocationManager, didUpdateHeading heading: CLHeading
        ) {
            // Negative values mean that the system does not know, here the whole heading.
            guard heading.headingAccuracy >= 0 else { return }
            turned.send(
                Heading(
                    magnetic: heading.magneticHeading,
                    geographic: heading.trueHeading < 0 ? nil : heading.trueHeading,
                    accuracy: heading.headingAccuracy))
        }

        nonisolated func locationManager(
            _: CLLocationManager, didUpdateLocations locations: [CLLocation]
        ) {
            MainActor.assumeIsolated {
                guard isWatching else { return }
                for location in locations where location.isValid {
                    moved.send(Position(location))
                }
            }
        }

        nonisolated func locationManager(_: CLLocationManager, didFailWithError error: any Error) {
            // iOS keeps trying after `locationUnknown`.
            guard (error as? CLError)?.code == .denied else { return }
            let message = error.localizedDescription
            MainActor.assumeIsolated {
                guard isWatching else { return }
                end()
                // Apple documents that the question blocks, so it must not run on the main thread.
                Task.detached { [lost] in
                    let isOn = CLLocationManager.locationServicesEnabled()
                    lost.send(
                        LocationLoss(
                            reason: isOn ? .permissionDenied : .unavailable, message: message))
                }
            }
        }
    }
#endif

extension LocationAccuracy {
    var meters: CLLocationAccuracy {
        switch self {
        case .low: kCLLocationAccuracyKilometer
        case .balanced: kCLLocationAccuracyHundredMeters
        case .high: kCLLocationAccuracyBest
        }
    }
}

extension CLLocation {
    /// A negative accuracy means that the place is not known.
    var isValid: Bool { horizontalAccuracy >= 0 }
}

extension Position {
    /// Negative values mean that the system does not know.
    init(_ location: CLLocation) {
        self.init(
            latitude: location.coordinate.latitude,
            longitude: location.coordinate.longitude,
            accuracy: location.horizontalAccuracy,
            altitude: location.verticalAccuracy > 0 ? location.altitude : nil,
            speed: location.speed < 0 ? nil : location.speed,
            course: location.course < 0 ? nil : location.course,
            at: location.timestamp.timeIntervalSince1970 * 1000)
    }
}
