import CoreLocation
import CrosstiveRuntime

/// The Swift implementation of the Location module.
final class LocationModule: LocationSpec {
    #if os(iOS)
        private let tracker = Tracker()
    #endif

    init() {}

    // iOS offers the exact position with every question.
    func requestPermission(options: LocationPermissionOptions?) async -> LocationPermission {
        await LocationRequest().isPermitted() ? .granted : .denied
    }

    func permission() async -> LocationPermission {
        switch CLLocationManager().authorizationStatus {
        case .authorizedAlways, .authorizedWhenInUse: .granted
        case .notDetermined: .notAsked
        default: .denied
        }
    }

    func isPrecise() async -> Bool {
        let manager = CLLocationManager()
        return await permission() == .granted && manager.accuracyAuthorization == .fullAccuracy
    }

    func isTurnedOn() async -> Bool {
        // Apple documents that this blocks, so it must not run on the main thread.
        await Task.detached { CLLocationManager.locationServicesEnabled() }.value
    }

    func current(options: CurrentOptions?) async throws(LocationError) -> Position {
        try await check()
        let accuracy = options?.accuracy ?? .balanced
        return Position(try await LocationRequest(accuracy.meters).location())
    }

    func lastKnown() async throws(LocationError) -> Position? {
        try await check()
        guard let last = CLLocationManager().location, last.isValid else { return nil }
        return Position(last)
    }

    #if os(iOS)
        func watch(options: WatchOptions?) async throws(LocationError) {
            let call = CallOrder.current
            try await check()
            await tracker.watch(
                accuracy: options?.accuracy ?? .balanced, distance: options?.distance ?? 0,
                after: call)
        }

        func unwatch() { tracker.unwatch() }

        func moved() -> AsyncStream<Position> { tracker.moved.stream() }
        func lost() -> AsyncStream<LocationLoss> { tracker.lost.stream() }
        func turned() -> AsyncStream<Heading> { tracker.headings() }
        func javaScriptStopped() { unwatch() }
    #endif

    private func check() async throws(LocationError) {
        guard await isTurnedOn() else { throw .unavailable }
        guard await permission() == .granted else { throw .permissionDenied }
    }

    func find(address: String) async throws(LocationError) -> [Coordinates] {
        do {
            return try await CLGeocoder().geocodeAddressString(address).compactMap { place in
                place.location.map {
                    Coordinates(
                        latitude: $0.coordinate.latitude, longitude: $0.coordinate.longitude)
                }
            }
        } catch CLError.geocodeFoundNoResult, CLError.geocodeFoundPartialResult {
            return []
        } catch CLError.network {
            throw .network
        } catch {
            throw .failed(message: error.localizedDescription)
        }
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

    init(_ accuracy: CLLocationAccuracy = kCLLocationAccuracyHundredMeters) {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = accuracy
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
        let found = locations.last(where: \.isValid)
        MainActor.assumeIsolated { finish(found.map { .success($0) } ?? .failure(.unavailable)) }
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
