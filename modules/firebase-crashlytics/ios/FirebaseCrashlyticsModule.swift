import CrosstiveRuntime
import FirebaseCore
import FirebaseCrashlytics
import Foundation

/// The Swift implementation of the FirebaseCrashlytics module.
final class FirebaseCrashlyticsModule: FirebaseCrashlyticsSpec {
    private let reporter = Reporter()

    init() {
        // Crashlytics catches crashes only once Firebase runs. The app creates the
        // module at launch on the main thread, so it starts before anything else.
        if Thread.isMainThread {
            MainActor.assumeIsolated { _ = try? reporter.start() }
        } else {
            Task { @MainActor [reporter] in _ = try? reporter.start() }
        }
    }

    func recordError(error: ReportedError) async throws(FirebaseCrashlyticsError) {
        try await reporter.record(error)
    }

    func log(message: String) {
        reporter.lines.log(message)
    }

    func setUserId(id: String) async throws(FirebaseCrashlyticsError) {
        try await reporter.use { $0.setUserID(id.isEmpty ? nil : id) }
    }

    func setAttributes(attributes: [String: String]) async throws(FirebaseCrashlyticsError) {
        try await reporter.use { $0.setCustomKeysAndValues(attributes) }
    }

    func setCollectionEnabled(enabled: Bool) async throws(FirebaseCrashlyticsError) {
        try await reporter.use { $0.setCrashlyticsCollectionEnabled(enabled) }
    }

    func collectionEnabled() async throws(FirebaseCrashlyticsError) -> Bool {
        try await reporter.use { $0.isCrashlyticsCollectionEnabled() }
    }

    func crashedLastRun() async throws(FirebaseCrashlyticsError) -> Bool {
        try await reporter.use { $0.didCrashDuringPreviousExecution() }
    }

    func hasUnsentReports() async throws(FirebaseCrashlyticsError) -> Bool {
        try await reporter.hasUnsentReports()
    }

    func sendUnsentReports() async throws(FirebaseCrashlyticsError) {
        try await reporter.handleUnsentReports { $0.sendUnsentReports() }
    }

    func deleteUnsentReports() async throws(FirebaseCrashlyticsError) {
        try await reporter.handleUnsentReports { $0.deleteUnsentReports() }
    }

    func crash() {
        Task { @MainActor [reporter] in
            _ = try? reporter.start()
            preconditionFailure("FirebaseCrashlytics.crash() ended the app to test reporting.")
        }
    }
}

/// Starts Firebase once from `Info.plist` and calls Crashlytics.
@MainActor
private final class Reporter {
    nonisolated let lines = Lines()
    /// Whether the app sent or deleted the waiting reports in this run.
    private var reportsHandled = false
    /// Crashlytics answers whether reports wait only to the first question of a run.
    private var unsentReports: Task<Bool, Never>?

    nonisolated init() {}

    /// Configures Firebase unless the app or another module did, which starts Crashlytics.
    func start() throws(FirebaseCrashlyticsError) -> Crashlytics {
        if FirebaseApp.app() == nil {
            guard let options = Self.options() else {
                lines.drop()
                throw .notConfigured
            }
            FirebaseApp.configure(options: options)
        }
        let crashlytics = Crashlytics.crashlytics()
        lines.started(crashlytics)
        return crashlytics
    }

    func use<Value>(_ body: (Crashlytics) -> Value) throws(FirebaseCrashlyticsError) -> Value {
        body(try start())
    }

    func record(_ error: ReportedError) throws(FirebaseCrashlyticsError) {
        let crashlytics = try start()
        // iOS records no fatal error through public API, so the report carries a key.
        if error.fatal == true { crashlytics.setCustomValue("true", forKey: "fatal") }
        let model = ExceptionModel(
            name: error.name.isEmpty ? "Error" : error.name, reason: error.message)
        model.stackTrace = javaScriptFrames(error.stack ?? "").map {
            StackFrame(symbol: $0.symbol, file: $0.file, line: $0.line ?? 0)
        }
        crashlytics.record(exceptionModel: model)
    }

    func hasUnsentReports() async throws(FirebaseCrashlyticsError) -> Bool {
        let crashlytics = try start()
        guard !reportsHandled else { return false }
        let check =
            unsentReports
            ?? Task {
                await withCheckedContinuation { continuation in
                    crashlytics.checkForUnsentReports { continuation.resume(returning: $0) }
                }
            }
        unsentReports = check
        return await check.value && !reportsHandled
    }

    func handleUnsentReports(_ handle: (Crashlytics) -> Void) throws(FirebaseCrashlyticsError) {
        handle(try start())
        reportsHandled = true
    }

    /// The options the app sets under `ios.infoPlist`.
    private static func options() -> FirebaseOptions? {
        func setting(_ key: String) -> String? {
            (Bundle.main.object(forInfoDictionaryKey: key) as? String).flatMap {
                $0.isEmpty ? nil : $0
            }
        }
        guard let appID = setting("FirebaseAppID"), let senderID = setting("FirebaseSenderID"),
            let apiKey = setting("FirebaseAPIKey"), let projectID = setting("FirebaseProjectID")
        else { return nil }
        let options = FirebaseOptions(googleAppID: appID, gcmSenderID: senderID)
        options.apiKey = apiKey
        options.projectID = projectID
        return options
    }
}

/// Log lines, kept in order until Crashlytics runs.
private final class Lines: @unchecked Sendable {
    private enum State {
        case waiting([String])
        case started
        case dropped
    }

    private let lock = NSLock()
    private var state = State.waiting([])

    func log(_ message: String) {
        lock.withLock {
            switch state {
            case .waiting(let lines): state = .waiting(lines + [message])
            case .started: Crashlytics.crashlytics().log(message)
            case .dropped: break
            }
        }
    }

    func started(_ crashlytics: Crashlytics) {
        lock.withLock {
            if case .waiting(let lines) = state {
                for line in lines { crashlytics.log(line) }
            }
            state = .started
        }
    }

    /// Without the Firebase keys no line can reach a report.
    func drop() {
        lock.withLock { state = .dropped }
    }
}
