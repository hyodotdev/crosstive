import CoreLocation
import CrosstiveRuntime
import UIKit

/// What `start` was called with, as it is kept between launches.
struct Plan: Codable {
    let accuracy: CLLocationAccuracy
    let distance: Double

    init(accuracy: TrackingAccuracy, distance: Double) {
        // NaN is not above 0, and JSON cannot hold infinity.
        self.distance = distance > 0 ? min(distance, CLLocationDistanceMax) : 0
        self.accuracy =
            switch accuracy {
            case .low: kCLLocationAccuracyKilometer
            case .balanced: kCLLocationAccuracyHundredMeters
            case .high: kCLLocationAccuracyBest
            }
    }
}

/// Follows the device for `start`.
@MainActor
final class Follower: NSObject, CLLocationManagerDelegate {
    /// Keeps the positions from before JavaScript listens.
    nonisolated let moved = Broadcast<[TrackedPosition]>(waits: true)
    private let manager = CLLocationManager()
    private static let key = "crosstive.background-location.plan"

    override init() {
        super.init()
        manager.delegate = self
    }

    private(set) var plan: Plan? {
        get {
            UserDefaults.standard.data(forKey: Self.key)
                .flatMap { try? JSONDecoder().decode(Plan.self, from: $0) }
        }
        set { UserDefaults.standard.set(try? JSONEncoder().encode(newValue), forKey: Self.key) }
    }

    func start(_ plan: Plan) {
        self.plan = plan
        run(plan)
    }

    func stop() {
        plan = nil
        manager.stopUpdatingLocation()
        manager.stopMonitoringSignificantLocationChanges()
    }

    /// Goes on after iOS ended the app and started it again.
    func resume() {
        if let plan { run(plan) }
    }

    private func run(_ plan: Plan) {
        manager.desiredAccuracy = plan.accuracy
        manager.distanceFilter = plan.distance > 0 ? plan.distance : kCLDistanceFilterNone
        manager.allowsBackgroundLocationUpdates = true
        manager.pausesLocationUpdatesAutomatically = false
        manager.showsBackgroundLocationIndicator = true
        manager.startUpdatingLocation()
        // Starts the app again after iOS ended it, once the device moved some hundred meters.
        manager.startMonitoringSignificantLocationChanges()
    }

    nonisolated func locationManager(
        _: CLLocationManager, didUpdateLocations locations: [CLLocation]
    ) {
        MainActor.assumeIsolated {
            // A negative accuracy means that the place is not valid.
            let valid = locations.filter { $0.horizontalAccuracy >= 0 }
            guard plan != nil, !valid.isEmpty else { return }
            AppEvents.shared.startJavaScript()
            moved.send(valid.map(TrackedPosition.init))
        }
    }

    // iOS goes on trying, and `permission` tells about a refusal.
    nonisolated func locationManager(_: CLLocationManager, didFailWithError _: any Error) {}
}

extension TrackedPosition {
    /// Negative values mean that the system does not know.
    fileprivate init(_ location: CLLocation) {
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
