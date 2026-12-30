import CoreLocation
import CrosstiveRuntime
import UIKit

/// The Swift implementation of the BackgroundLocation module.
final class BackgroundLocationModule: BackgroundLocationSpec {
    private let follower: Follower
    private let fence: any Fence
    private let changes = Changes()
    private let stops = Stops()

    /// Runs while the app launches, so that what iOS started it for arrives.
    init() {
        follower = onMain { Follower() }
        if #available(iOS 17, *) {
            fence = MonitorFence()
        } else {
            fence = onMain { RegionFence() }
        }
        onMain { [follower, fence] in
            follower.resume()
            fence.resume()
            guard !UIApplication.shared.isProtectedDataAvailable else { return }
            // Before the first unlock after a restart of the device the plan and the areas
            // cannot be read. Both take a second `resume`.
            NotificationCenter.default.addObserver(
                forName: UIApplication.protectedDataDidBecomeAvailableNotification, object: nil,
                queue: .main
            ) { _ in
                MainActor.assumeIsolated {
                    follower.resume()
                    fence.resume()
                }
            }
        }
        // Adds back the areas iOS lost, for example after an update to iOS 17.
        Task { [changes, fence] in
            await changes.run {
                if !StoredAreas.all.isEmpty { await fence.watch(StoredAreas.all) }
            }
        }
    }

    func requestPermission() async -> BackgroundLocationPermission { await Permission().request() }

    func permission() async -> BackgroundLocationPermission {
        .init(CLLocationManager().authorizationStatus)
    }

    func start(options: TrackingOptions) async throws(BackgroundLocationError) {
        let call = CallOrder.current
        try await check(needsAlways: false)
        guard await UIApplication.shared.applicationState != .background else { throw .busy }
        let plan = Plan(accuracy: options.accuracy ?? .balanced, distance: options.distance ?? 10)
        await MainActor.run {
            if !stops.came(after: call) { follower.start(plan) }
        }
    }

    func stop() async {
        stops.add()
        await follower.stop()
    }

    // The plan stays when the user takes the permission back, for when they give it again.
    func isTracking() async -> Bool {
        guard await follower.plan != nil else { return false }
        return switch await permission() {
        case .always, .whileInUse: true
        case .denied, .notAsked: false
        }
    }

    func moved() -> AsyncStream<[TrackedPosition]> { follower.moved.stream() }

    func setAreas(areas: [Area]) async throws(BackgroundLocationError) {
        try await changes.run {
            do throws(BackgroundLocationError) {
                if !areas.isEmpty { try await self.check(needsAlways: true) }
                try Self.validate(areas)
                await self.fence.watch(areas)
                return Result<Void, BackgroundLocationError>.success(())
            } catch {
                return .failure(error)
            }
        }.get()
    }

    func areas() async -> [Area] { await StoredAreas.all }
    func crossed() -> AsyncStream<AreaCrossing> { fence.crossed.stream() }

    private static func validate(_ areas: [Area]) throws(BackgroundLocationError) {
        let limit = 20
        guard areas.count <= limit else {
            throw .tooMany
        }
        guard Set(areas.map(\.id)).count == areas.count else {
            throw .invalidInput(message: "Two areas have the same id.")
        }
        // The limit of Google Play services, so that an id works on both platforms.
        if let long = areas.first(where: { $0.id.isEmpty || $0.id.count > 100 }) {
            throw .invalidInput(message: "An id has 1 to 100 characters, not \(long.id.count).")
        }
        for area in areas {
            let center = CLLocationCoordinate2D(latitude: area.latitude, longitude: area.longitude)
            guard CLLocationCoordinate2DIsValid(center), area.radius > 0, area.radius.isFinite
            else { throw .invalidInput(message: "The area \(area.id) is not on the map.") }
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

/// Runs the changes of the areas one after the other, in the order the app asked for them.
@MainActor
private final class Changes {
    private var last: Task<Void, Never>?

    nonisolated init() {}

    func run<T: Sendable>(_ change: @escaping @MainActor () async -> T) async -> T {
        let task = Task { [last] in
            await last?.value
            return await change()
        }
        last = Task { _ = await task.value }
        return await task.value
    }
}

extension BackgroundLocationPermission {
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

    func request() async -> BackgroundLocationPermission {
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
        if UIApplication.shared.applicationState != .active {
            // The first question still closes, and the app does not leave the front twice.
            let active = center.notifications(named: UIApplication.didBecomeActiveNotification)
            _ = await Self.first(of: active, within: 2)
        }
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
