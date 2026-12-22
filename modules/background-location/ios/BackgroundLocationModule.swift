import CoreLocation
import CrosstiveRuntime
import UIKit

/// The Swift implementation of the BackgroundLocation module.
final class BackgroundLocationModule: BackgroundLocationSpec {
    private let follower: Follower
    private let fence: any Fence

    /// Runs while the app launches, so that what iOS started it for arrives.
    init() {
        follower = MainActor.assumeIsolated { Follower() }
        if #available(iOS 17, *) {
            fence = MonitorFence()
        } else {
            fence = MainActor.assumeIsolated { RegionFence() }
        }
        MainActor.assumeIsolated { [follower, fence] in
            follower.resume()
            fence.resume()
        }
    }

    func requestPermission() async -> BackgroundLocationAccess { await Permission().request() }

    func permission() async -> BackgroundLocationAccess {
        .init(CLLocationManager().authorizationStatus)
    }

    func start(options: TrackingOptions) async throws(BackgroundLocationError) {
        try await check(needsAlways: false)
        guard await UIApplication.shared.applicationState != .background else { throw .notVisible }
        await follower.start(
            Plan(accuracy: options.accuracy ?? .balanced, distance: options.distance ?? 10))
    }

    func stop() async { await follower.stop() }
    func tracking() async -> Bool { await follower.plan != nil }
    func moved() -> AsyncStream<[TrackedPosition]> { follower.moved.stream() }

    func setAreas(areas: [Area]) async throws(BackgroundLocationError) {
        if !areas.isEmpty { try await check(needsAlways: true) }
        try Self.validate(areas)
        await fence.watch(areas)
    }

    func areas() async -> [Area] { StoredAreas.all }
    func crossed() -> AsyncStream<AreaCrossing> { fence.crossed.stream() }

    private static func validate(_ areas: [Area]) throws(BackgroundLocationError) {
        let limit = 20
        guard areas.count <= limit else {
            throw .invalidArea(message: "iOS watches \(limit) areas, not \(areas.count).")
        }
        guard Set(areas.map(\.id)).count == areas.count else {
            throw .invalidArea(message: "Two areas have the same id.")
        }
        // The limit of Google Play services, so that an id works on both platforms.
        if let long = areas.first(where: { $0.id.isEmpty || $0.id.count > 100 }) {
            throw .invalidArea(message: "An id has 1 to 100 characters, not \(long.id.count).")
        }
        for area in areas {
            let center = CLLocationCoordinate2D(latitude: area.latitude, longitude: area.longitude)
            guard CLLocationCoordinate2DIsValid(center), area.radius > 0, area.radius.isFinite
            else { throw .invalidArea(message: "The area \(area.id) is not on the map.") }
        }
    }

    private func check(needsAlways: Bool) async throws(BackgroundLocationError) {
        // Apple documents that this blocks, so it must not run on the main thread.
        let isOn = await Task.detached { CLLocationManager.locationServicesEnabled() }.value
        guard isOn else { throw .unavailable }
        switch await permission() {
        case .always: return
        case .whileInUse where !needsAlways: return
        default: throw .permissionDenied
        }
    }
}

extension BackgroundLocationAccess {
    init(_ status: CLAuthorizationStatus) {
        self =
            switch status {
            case .authorizedAlways: .always
            case .authorizedWhenInUse: .whileInUse
            case .notDetermined: .notAsked
            default: .denied
            }
    }
}

/// Asks the user, first for the location while the app is in use, then for always.
@MainActor
private final class Permission: NSObject, CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var answer: CheckedContinuation<Void, Never>?

    override init() {
        super.init()
        manager.delegate = self
    }

    func request() async -> BackgroundLocationAccess {
        if manager.authorizationStatus == .notDetermined {
            await withCheckedContinuation { continuation in
                answer = continuation
                manager.requestWhenInUseAuthorization()
            }
        }
        if manager.authorizationStatus == .authorizedWhenInUse { await requestAlways() }
        return .init(manager.authorizationStatus)
    }

    /// iOS asks this once. It says nothing when it does not ask again, or when the user keeps the
    /// answer, so the end of its question is the app becoming active again.
    private func requestAlways() async {
        let center = NotificationCenter.default
        let resigned = center.notifications(named: UIApplication.willResignActiveNotification)
        manager.requestAlwaysAuthorization()
        let isAsking = await Self.first(of: resigned, within: 0.6)
        guard isAsking else { return }
        let active = center.notifications(named: UIApplication.didBecomeActiveNotification)
        _ = await Self.first(of: active, within: 600)
    }

    private nonisolated static func first(
        of notifications: NotificationCenter.Notifications, within seconds: Double
    ) async -> Bool {
        await withTaskGroup(of: Bool.self) { group in
            group.addTask {
                for await _ in notifications.map({ _ in true }) { return true }
                return false
            }
            group.addTask {
                try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
                return false
            }
            defer { group.cancelAll() }
            return await group.next() ?? false
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_: CLLocationManager) {
        MainActor.assumeIsolated {
            guard manager.authorizationStatus != .notDetermined else { return }
            answer?.resume()
            answer = nil
        }
    }
}
