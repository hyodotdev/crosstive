import CrosstiveRuntime
import Darwin
import UIKit

/// The Swift implementation of the Diagnostics module.
final class DiagnosticsModule: DiagnosticsSpec {
    private let start: StartTimes
    #if os(iOS)
        private let received = ReceivedReports()
    #endif

    /// Runs while the app launches, before JavaScript starts.
    init() {
        start = MainActor.assumeIsolated { StartTimes() }
        #if os(iOS)
            received.begin()
        #endif
    }

    func startup() -> Startup { start.value }

    func markReady() { start.markReady() }

    func memory() async throws(DiagnosticsError) -> MemoryUse {
        var info = task_vm_info_data_t()
        let size = MemoryLayout<task_vm_info_data_t>.size
        var count = mach_msg_type_number_t(size / MemoryLayout<natural_t>.size)
        let result = withUnsafeMutablePointer(to: &info) { info in
            info.withMemoryRebound(to: integer_t.self, capacity: Int(count)) {
                task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count)
            }
        }
        guard result == KERN_SUCCESS else {
            throw .failed(message: String(cString: mach_error_string(result)))
        }
        // The Simulator has no limit, and answers 0.
        let left = os_proc_available_memory()
        return MemoryUse(
            usedBytes: Double(info.phys_footprint), availableBytes: left > 0 ? Double(left) : nil)
    }

    #if os(iOS)
        func reports() async throws(DiagnosticsError) -> [DiagnosticReport] {
            received.store.all().map(\.report)
        }

        func remove(ids: [String]) async throws(DiagnosticsError) {
            received.store.remove(ids)
        }
    #endif
}

/// When the parts of this start happened.
private final class StartTimes: @unchecked Sendable {
    private let lock = NSLock()
    /// When the process began, or the user opened an app that iOS had warmed up.
    private let began: Date
    /// When the app was done launching and waited for its screen.
    private var launched: Date?
    /// Whether the user opened the app, and not iOS for something in the background.
    private var isOpened = false
    private var firstScreen: Date?
    private var ready: Date?
    private var observers: [NSObjectProtocol] = []

    @MainActor
    init() {
        // iOS may have started the process long before the user opened the app.
        let isPrewarmed = ProcessInfo.processInfo.environment["ActivePrewarm"] == "1"
        began = isPrewarmed ? Date() : Self.processStart ?? Date()
        // An app without scenes knows at once. One with scenes is in the background until then.
        isOpened = UIApplication.shared.applicationState != .background
        DispatchQueue.main.async { [weak self] in
            self?.lock.withLock { self?.launched = Date() }
        }
        observe(UIScene.willConnectNotification) { $0.didConnect() }
        // React Native posts it when the first view of a root comes on the screen.
        observe(Notification.Name("RCTContentDidAppearNotification")) { $0.didDraw() }
    }

    var value: Startup {
        lock.withLock { Startup(firstScreenMs: since(firstScreen), readyMs: since(ready)) }
    }

    func markReady() { lock.withLock { ready = ready ?? Date() } }

    /// A screen that comes with the launch is why the app started.
    private func didConnect() {
        lock.withLock {
            guard firstScreen == nil else { return }
            isOpened = isOpened || launched.map { Date().timeIntervalSince($0) < 1 } ?? true
        }
    }

    private func didDraw() {
        lock.withLock {
            firstScreen = firstScreen ?? Date()
            observers.forEach(NotificationCenter.default.removeObserver)
            observers = []
        }
    }

    @MainActor
    private func observe(
        _ name: Notification.Name, _ run: @escaping @Sendable (StartTimes) -> Void
    ) {
        observers.append(
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) {
                [weak self] _ in self.map(run)
            })
    }

    private func since(_ time: Date?) -> Double? {
        guard isOpened, let time else { return nil }
        return time.timeIntervalSince(began) * 1000
    }

    private static var processStart: Date? {
        var process = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var query = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&query, 4, &process, &size, nil, 0) == 0, size > 0 else { return nil }
        let start = process.kp_proc.p_starttime
        return Date(
            timeIntervalSince1970: Double(start.tv_sec) + Double(start.tv_usec) / 1_000_000)
    }
}
