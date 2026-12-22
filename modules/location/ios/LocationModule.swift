import CoreLocation

/// The Swift implementation of the Location module.
final class LocationModule: LocationSpec {
    init() {}

    func requestPermission() async -> LocationAccess {
        await LocationRequest().isPermitted() ? .granted : .denied
    }

    func servicesEnabled() async -> Bool {
        // Apple documents that this blocks, so it must not run on the main thread.
        await Task.detached { CLLocationManager.locationServicesEnabled() }.value
    }

    func current() async throws(LocationError) -> Position {
        guard await servicesEnabled() else { throw .unavailable }
        let location = try await LocationRequest().location()
        return Position(
            latitude: location.coordinate.latitude,
            longitude: location.coordinate.longitude,
            accuracy: location.horizontalAccuracy
        )
    }

    func address(latitude: Double, longitude: Double) async throws(LocationError) -> Address? {
        do {
            let location = CLLocation(latitude: latitude, longitude: longitude)
            // MapKit's replacement returns no region, district, street, or postal code.
            return try await CLGeocoder().reverseGeocodeLocation(location).first.map { place in
                Address(
                    countryCode: place.isoCountryCode,
                    region: place.administrativeArea,
                    subregion: place.subAdministrativeArea,
                    city: place.locality,
                    district: place.subLocality,
                    street: place.thoroughfare,
                    postalCode: place.postalCode
                )
            }
        } catch CLError.geocodeFoundNoResult, CLError.geocodeFoundPartialResult {
            return nil
        } catch CLError.network {
            throw .network
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }
}

/// One question to a location manager, which answers through its delegate.
@MainActor
private final class LocationRequest: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var permission: CheckedContinuation<Void, Never>?
    private var location: CheckedContinuation<Result<CLLocation, LocationError>, Never>?

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
    }

    private var isAllowed: Bool {
        manager.authorizationStatus == .authorizedWhenInUse
            || manager.authorizationStatus == .authorizedAlways
    }

    /// Asks when the user has not answered yet.
    func isPermitted() async -> Bool {
        if manager.authorizationStatus == .notDetermined {
            await withCheckedContinuation { continuation in
                permission = continuation
                manager.requestWhenInUseAuthorization()
            }
        }
        return isAllowed
    }

    func location() async throws(LocationError) -> CLLocation {
        guard isAllowed else { throw .permissionDenied }
        return try await withCheckedContinuation { continuation in
            location = continuation
            manager.requestLocation()
        }.get()
    }

    // The manager calls its delegate on the thread that made it: the main one.
    nonisolated func locationManagerDidChangeAuthorization(_: CLLocationManager) {
        MainActor.assumeIsolated {
            // Also called once for a new manager, before the user answered.
            guard manager.authorizationStatus != .notDetermined else { return }
            permission?.resume()
            permission = nil
        }
    }

    nonisolated func locationManager(
        _: CLLocationManager, didUpdateLocations locations: [CLLocation]
    ) {
        guard let found = locations.last else { return }
        MainActor.assumeIsolated { finish(.success(found)) }
    }

    nonisolated func locationManager(_: CLLocationManager, didFailWithError error: any Error) {
        let reason: LocationError =
            switch error {
            case CLError.locationUnknown: .unavailable
            case CLError.denied: .permissionDenied
            case CLError.network: .network
            default: .failed(message: error.localizedDescription)
            }
        MainActor.assumeIsolated { finish(.failure(reason)) }
    }

    private func finish(_ result: Result<CLLocation, LocationError>) {
        location?.resume(returning: result)
        location = nil
    }
}
