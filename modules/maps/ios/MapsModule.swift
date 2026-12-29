import CrosstiveRuntime
import MapKit

/// The Swift implementation of the Maps module.
final class MapsModule: MapsSpec {
    init() {}

    func openDirections(to: MapDestination) async throws(MapsError) {
        let point = CLLocationCoordinate2D(latitude: to.latitude, longitude: to.longitude)
        guard CLLocationCoordinate2DIsValid(point) else {
            throw .invalidInput(message: "There is no place at \(to.latitude), \(to.longitude).")
        }
        let place: MKMapItem
        if #available(iOS 26, *) {
            place = MKMapItem(
                location: CLLocation(latitude: point.latitude, longitude: point.longitude),
                address: nil)
        } else {
            place = MKMapItem(placemark: MKPlacemark(coordinate: point))
        }
        place.name = to.name
        let mode =
            switch to.by {
            case .driving: MKLaunchOptionsDirectionsModeDriving
            case .walking: MKLaunchOptionsDirectionsModeWalking
            case .transit: MKLaunchOptionsDirectionsModeTransit
            case nil: MKLaunchOptionsDirectionsModeDefault
            }
        let opened = await Self.open(place, [MKLaunchOptionsDirectionsModeKey: mode])
        if !opened { throw .unavailable }
    }

    @MainActor
    private static func open(_ place: MKMapItem, _ options: [String: String]) async -> Bool {
        await withCheckedContinuation { continuation in
            place.openInMaps(launchOptions: options, from: nil) {
                continuation.resume(returning: $0)
            }
        }
    }
}
