import BackgroundTasks
import CrosstiveRuntime
import os

/// The scheduled tasks and the runs in progress. iOS allows an app one waiting
/// request of each kind, so all tasks of a kind share it.
@MainActor
final class Scheduler {
    nonisolated let expiring = Broadcast<BackgroundRun>()

    /// The two kinds of background time iOS gives.
    private enum Kind: String, CaseIterable {
        /// About 30 seconds, on battery too.
        case refresh = "crosstive.background-refresh"
        /// Minutes, while the device charges.
        case processing = "crosstive.background-processing"
    }

    private struct Run {
        let name: String
        /// What iOS started for this run, or `nil` for one the app asked for.
        let task: BGTask?
        var isReported: Bool
    }

    private var runs: [String: Run] = [:]
    /// Who hears of runs, by the key it leaves with.
    private var listeners: [UUID: AsyncStream<BackgroundRun>.Continuation] = [:]
    private static let log = Logger(subsystem: "crosstive", category: "background-tasks")

    nonisolated init() {}

    func register() {
        for kind in Kind.allCases {
            let accepted = BGTaskScheduler.shared.register(
                forTaskWithIdentifier: kind.rawValue, using: .main
            ) { task in
                nonisolated(unsafe) let task = task
                MainActor.assumeIsolated { self.begin(task, kind) }
            }
            if !accepted {
                Self.log.error("Info.plist does not permit \(kind.rawValue): build the app again.")
            }
        }
    }

    // MARK: - Plans

    var names: [String] { plans.keys.sorted() }

    private static let key = "crosstive.background-tasks"

    private var plans: [String: Plan] {
        get {
            UserDefaults.standard.data(forKey: Self.key)
                .flatMap { try? JSONDecoder().decode([String: Plan].self, from: $0) } ?? [:]
        }
        set { UserDefaults.standard.set(try? JSONEncoder().encode(newValue), forKey: Self.key) }
    }

    func schedule(_ name: String, _ plan: Plan) async throws(BackgroundTasksError) {
        let before = plans[name]
        if before?.hasOptions(of: plan) != true { plans[name] = plan }
        do {
            try await submit()
        } catch {
            plans[name] = before
            throw .failed(message: error.localizedDescription)
        }
    }

    func cancel(_ name: String) async {
        plans[name] = nil
        try? await submit()
    }

    /// Asks iOS for the next run of each kind.
    private func submit() async throws {
        for kind in Kind.allCases {
            let waiting = plans.values.filter { $0.needsCharging == (kind == .processing) }
            guard let due = waiting.map(\.due).min() else {
                BGTaskScheduler.shared.cancel(taskRequestWithIdentifier: kind.rawValue)
                continue
            }
            do {
                try await Self.submit(
                    kind, due: due, needsNetwork: waiting.contains(where: \.needsNetwork))
            } catch let error as BGTaskScheduler.Error where error.code == .unavailable {
                // A simulator, or the user turned Background App Refresh off. The plan stays.
                Self.log.info("iOS runs no background tasks here now.")
            }
        }
    }

    /// Off the main thread: iOS may take its time to answer.
    private nonisolated static func submit(
        _ kind: Kind, due: Date, needsNetwork: Bool
    ) async throws {
        let request: BGTaskRequest
        switch kind {
        case .refresh: request = BGAppRefreshTaskRequest(identifier: kind.rawValue)
        case .processing:
            let processing = BGProcessingTaskRequest(identifier: kind.rawValue)
            processing.requiresExternalPower = true
            processing.requiresNetworkConnectivity = needsNetwork
            request = processing
        }
        request.earliestBeginDate = due
        // Xcode 26 does not know this method of iOS 27.
        #if compiler(>=6.4)
            if #available(iOS 27.0, *) {
                return try await BGTaskScheduler.shared.submitTaskRequest(request)
            }
        #endif
        try BGTaskScheduler.shared.submit(request)
    }

    // MARK: - Runs

    /// iOS gave the app time in the background.
    private func begin(_ task: BGTask, _ kind: Kind) {
        let due = plans.filter {
            $0.value.needsCharging == (kind == .processing) && $0.value.due <= Date()
        }
        for (name, plan) in due { plans[name]?.due = Date(timeIntervalSinceNow: plan.interval) }
        Task { try? await submit() }
        guard !due.isEmpty else { return task.setTaskCompleted(success: true) }
        nonisolated(unsafe) let given = task
        task.expirationHandler = {
            DispatchQueue.main.async { MainActor.assumeIsolated { self.expire(given) } }
        }
        AppEvents.shared.startJavaScript()
        for name in due.keys.sorted() { start(name, task) }
    }

    func runNow(_ name: String) throws(BackgroundTasksError) {
        guard plans[name] != nil else { throw .notScheduled }
        start(name, nil)
    }

    private func start(_ name: String, _ task: BGTask?) {
        let id = UUID().uuidString
        runs[id] = Run(name: name, task: task, isReported: !listeners.isEmpty)
        for listener in listeners.values { listener.yield(BackgroundRun(id: id, name: name)) }
    }

    /// Reports every later run to `listener`, and first those not finished, which may be what
    /// started JavaScript.
    func add(_ listener: AsyncStream<BackgroundRun>.Continuation) {
        let key = UUID()
        listener.onTermination = { _ in
            Task { @MainActor in self.listeners[key] = nil }
        }
        listeners[key] = listener
        for (id, run) in runs {
            runs[id]?.isReported = true
            listener.yield(BackgroundRun(id: id, name: run.name))
        }
    }

    func finish(_ id: String) {
        guard let task = runs.removeValue(forKey: id)?.task else { return }
        if !runs.values.contains(where: { $0.task === task }) {
            task.setTaskCompleted(success: true)
        }
    }

    /// iOS takes the time back. An app that does not answer within seconds is ended.
    private func expire(_ task: BGTask) {
        let ended = runs.filter { $0.value.task === task }
        guard !ended.isEmpty else { return }
        for (id, run) in ended {
            if run.isReported {
                expiring.send(BackgroundRun(id: id, name: run.name))
            } else {
                Self.log.error(
                    "Nothing listens to BackgroundTasks.onStarted. Listen in a file index.js imports."
                )
            }
        }
        Task {
            // Time for JavaScript to keep what is done.
            try? await Task.sleep(nanoseconds: 2 * NSEC_PER_SEC)
            let left = runs.filter { $0.value.task === task }.keys
            guard !left.isEmpty else { return }
            for id in left { runs[id] = nil }
            task.setTaskCompleted(success: false)
        }
    }
}
