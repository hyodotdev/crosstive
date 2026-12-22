import BackgroundTasks
import CrosstiveRuntime
import UIKit

/// The Swift implementation of the BackgroundTasks module.
final class BackgroundTasksModule: BackgroundTasksSpec {
    private let scheduler = Scheduler()

    /// Runs while the app launches, the only time iOS accepts a handler.
    init() {
        MainActor.assumeIsolated { scheduler.register() }
    }

    func permission() async -> BackgroundPermission {
        await UIApplication.shared.backgroundRefreshStatus == .available ? .granted : .denied
    }

    func schedule(name: String, options: TaskOptions?) async throws(BackgroundTasksError) {
        let minutes = options?.everyMinutes ?? 60
        guard !name.isEmpty else { throw .invalidInput(message: "The name is empty.") }
        guard minutes >= 15, minutes.isFinite else {
            throw .invalidInput(message: "everyMinutes is \(minutes); it must be 15 or more.")
        }
        try await scheduler.schedule(
            name,
            Plan(
                interval: minutes * 60, needsNetwork: options?.needsNetwork == true,
                needsCharging: options?.needsCharging == true))
    }

    func cancel(name: String) async { await scheduler.cancel(name) }

    func scheduled() async -> [String] { await scheduler.names }

    func runNow(name: String) async throws(BackgroundTasksError) {
        try await scheduler.runNow(name)
    }

    func started() -> AsyncStream<BackgroundRun> {
        let (stream, listener) = AsyncStream.makeStream(of: BackgroundRun.self)
        Task { @MainActor [scheduler] in scheduler.add(listener) }
        return stream
    }

    func expiring() -> AsyncStream<BackgroundRun> { scheduler.expiring.stream() }

    func finish(id: String) {
        Task { @MainActor [scheduler] in scheduler.finish(id) }
    }
}

/// A scheduled task, as it is kept between launches.
struct Plan: Codable {
    let interval: TimeInterval
    let needsNetwork: Bool
    let needsCharging: Bool
    var due = Date.distantPast

    init(interval: TimeInterval, needsNetwork: Bool, needsCharging: Bool) {
        self.interval = interval
        self.needsNetwork = needsNetwork
        self.needsCharging = needsCharging
        due = Date(timeIntervalSinceNow: interval)
    }

    func hasOptions(of other: Plan) -> Bool {
        interval == other.interval && needsNetwork == other.needsNetwork
            && needsCharging == other.needsCharging
    }
}
