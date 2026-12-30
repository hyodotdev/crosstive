import CoreLocation
import CrosstiveRuntime

/// Watches areas for `setAreas`.
@MainActor
protocol Fence: AnyObject, Sendable {
    /// Keeps the crossings from before JavaScript listens.
    nonisolated var crossed: Broadcast<AreaCrossing> { get }
    func watch(_ areas: [Area]) async
    /// Goes on after a launch.
    func resume()
}

/// The areas, kept between launches.
@MainActor
enum StoredAreas {
    private static let key = "crosstive.background-location.areas"

    static var all: [Area] {
        get {
            let stored = UserDefaults.standard.dictionary(forKey: key) as? [String: [Double]]
            return (stored ?? [:]).sorted { $0.key < $1.key }.map { id, circle in
                Area(id: id, latitude: circle[0], longitude: circle[1], radius: circle[2])
            }
        }
        set {
            known = Set(newValue.map(\.id))
            let circles = newValue.map { ($0.id, [$0.latitude, $0.longitude, $0.radius]) }
            UserDefaults.standard.set(
                Dictionary(uniqueKeysWithValues: circles), forKey: key)
        }
    }

    /// The areas since this start of the app, as `all` is empty before the first unlock.
    private static var known: Set<String>?

    /// Whether the app gave the area up. iOS may still tell of it.
    static func isGone(_ id: String) -> Bool { known?.contains(id) == false }

    /// The ids of the areas the device was in, which tells a crossing from a first look.
    static var inside: Set<String> {
        get { Set(UserDefaults.standard.stringArray(forKey: key + ".inside") ?? []) }
        set { UserDefaults.standard.set(Array(newValue), forKey: key + ".inside") }
    }
}

extension Broadcast<AreaCrossing> {
    @MainActor fileprivate func report(_ id: String, entered: Bool, at date: Date) {
        guard !StoredAreas.isGone(id) else { return }
        AppEvents.shared.startJavaScript()
        send(AreaCrossing(id: id, entered: entered, at: date.timeIntervalSince1970 * 1000))
    }
}

/// From iOS 17 on.
@available(iOS 17, *)
@MainActor
final class MonitorFence: Fence {
    nonisolated let crossed = Broadcast<AreaCrossing>(waits: true)
    private var monitor: Task<CLMonitor, Never>?
    /// The `CLServiceSession` of iOS 18, without which the monitor ends with the app.
    private var session: AnyObject?

    nonisolated init() {}

    func resume() {
        guard !StoredAreas.all.isEmpty else { return }
        holdSession()
        _ = running()
    }

    /// Goes on while there are areas. Without the permission it would ask the user.
    private func holdSession() {
        guard #available(iOS 18, *) else { return }
        if StoredAreas.all.isEmpty || CLLocationManager().authorizationStatus != .authorizedAlways {
            session = nil
        } else if session == nil {
            session = CLServiceSession(authorization: .always)
        }
    }

    func watch(_ areas: [Area]) async {
        let before = Dictionary(uniqueKeysWithValues: StoredAreas.all.map { ($0.id, $0) })
        StoredAreas.all = areas
        holdSession()
        let monitor = await running().value
        let watched = await Set(monitor.identifiers)
        // `before` is empty before the first unlock after a restart, the monitor is not.
        let staying = Set(areas.filter { before[$0.id] == $0 }.map(\.id))
        for id in watched.union(before.keys) where !staying.contains(id) {
            await monitor.remove(id)
            StoredAreas.inside.remove(id)
        }
        // An area that stays keeps its state, so it is not reported again.
        for area in areas where before[area.id] != area || !watched.contains(area.id) {
            let center = CLLocationCoordinate2D(latitude: area.latitude, longitude: area.longitude)
            await monitor.add(
                CLMonitor.CircularGeographicCondition(center: center, radius: area.radius),
                identifier: area.id)
        }
    }

    /// iOS allows one monitor of a name, so it stays.
    private func running() -> Task<CLMonitor, Never> {
        if let monitor { return monitor }
        let made = Task { await CLMonitor("crosstive") }
        monitor = made
        Task { [crossed] in
            let monitor = await made.value
            do {
                for try await event in await monitor.events
                where event.state == .satisfied || event.state == .unsatisfied {
                    let id = event.identifier
                    let entered = event.state == .satisfied
                    let inside = StoredAreas.inside
                    guard entered != inside.contains(id), !StoredAreas.isGone(id) else { continue }
                    StoredAreas.inside = entered ? inside.union([id]) : inside.subtracting([id])
                    crossed.report(id, entered: entered, at: event.date)
                }
            } catch {}
        }
        return made
    }
}

/// Before iOS 17.
@available(iOS, deprecated: 17, message: "Use MonitorFence")
@MainActor
final class RegionFence: NSObject, Fence, CLLocationManagerDelegate {
    nonisolated let crossed = Broadcast<AreaCrossing>(waits: true)
    private let manager = CLLocationManager()

    // iOS keeps the regions itself, and reports to the first delegate after a launch.
    func resume() { manager.delegate = self }

    func watch(_ areas: [Area]) {
        let before = StoredAreas.all
        StoredAreas.all = areas
        // An area that stays keeps its state, so it is not reported again.
        let staying = Set(areas.filter(before.contains).map(\.id))
        let watched = manager.monitoredRegions
        for region in watched where !staying.contains(region.identifier) {
            manager.stopMonitoring(for: region)
        }
        let kept = staying.intersection(watched.map(\.identifier))
        for area in areas where !kept.contains(area.id) {
            let center = CLLocationCoordinate2D(latitude: area.latitude, longitude: area.longitude)
            let region = CLCircularRegion(
                center: center, radius: min(area.radius, manager.maximumRegionMonitoringDistance),
                identifier: area.id)
            manager.startMonitoring(for: region)
            manager.requestState(for: region)
        }
    }

    // Reports the area the device is in at the start as well.
    nonisolated func locationManager(
        _: CLLocationManager, didDetermineState state: CLRegionState, for region: CLRegion
    ) {
        let id = region.identifier
        MainActor.assumeIsolated {
            guard state == .inside else { return }
            crossed.report(id, entered: true, at: Date())
        }
    }

    nonisolated func locationManager(_: CLLocationManager, didExitRegion region: CLRegion) {
        let id = region.identifier
        MainActor.assumeIsolated { crossed.report(id, entered: false, at: Date()) }
    }
}
