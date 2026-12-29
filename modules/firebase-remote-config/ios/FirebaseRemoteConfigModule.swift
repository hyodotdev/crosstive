import CrosstiveRuntime
import FirebaseCore
import FirebaseRemoteConfig
import Foundation

/// The Swift implementation of the FirebaseRemoteConfig module.
final class FirebaseRemoteConfigModule: FirebaseRemoteConfigSpec {
    /// Firebase answers a fetch at once, without new values, while another one runs.
    @MainActor private var last: Task<Void, Never>?

    init() {
        // The app creates the module at launch on the main thread, where Firebase starts.
        onMain { Self.startFirebase() }
    }

    func text(key: String) -> String? {
        guard let value = config?.configValue(forKey: key), value.source != .static else {
            return nil
        }
        return value.stringValue
    }

    func number(key: String) -> Double? {
        // Swift also reads words such as `nan`, which Android does not.
        text(key: key)?.trimmingCharacters(in: .whitespacesAndNewlines)
            .range(
                of: #"^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?\z"#,
                options: .regularExpression
            )
            .flatMap { _ in text(key: key) }
            .flatMap { Double($0.trimmingCharacters(in: .whitespacesAndNewlines)) }
    }

    func boolean(key: String) -> Bool? {
        switch text(key: key)?.lowercased() {
        case "true", "1", "yes", "y", "t", "on": true
        case "false", "0", "no", "n", "f", "off": false
        default: nil
        }
    }

    func all() -> [String: String] {
        guard let config else { return [:] }
        return Dictionary(
            uniqueKeysWithValues: config.allKeys(from: .remote).map {
                ($0, config.configValue(forKey: $0).stringValue)
            })
    }

    func refresh(maxAgeMs: Double?) async throws(FirebaseRemoteConfigError) -> Bool {
        try await fetch(maxAgeMs: maxAgeMs)
        return try await activate()
    }

    func fetch(maxAgeMs: Double?) async throws(FirebaseRemoteConfigError) {
        let config = try configured()
        let age = (maxAgeMs ?? Self.halfDay) / 1000
        try await inTurn {
            do {
                guard try await config.fetch(withExpirationDuration: age) == .success else {
                    return .failure(.failed(message: "Firebase fetched nothing."))
                }
                return .success(())
            } catch { return .failure(self.reason(error)) }
        }.get()
    }

    @MainActor
    private func inTurn(
        _ work: @escaping @Sendable () async -> Result<Void, FirebaseRemoteConfigError>
    ) async -> Result<Void, FirebaseRemoteConfigError> {
        let task = Task { [last] in
            await last?.value
            return await work()
        }
        last = Task { _ = await task.value }
        return await task.value
    }

    func activate() async throws(FirebaseRemoteConfigError) -> Bool {
        let config = try configured()
        do { return try await config.activate() } catch { throw reason(error) }
    }

    func updated() -> AsyncStream<ConfigUpdate> {
        AsyncStream { continuation in
            let registration = config?.addOnConfigUpdateListener { update, error in
                if let update {
                    continuation.yield(ConfigUpdate(keys: update.updatedKeys.sorted()))
                }
                if let error { NSLog("Crosstive hears no new config: %@", "\(error)") }
            }
            continuation.onTermination = { _ in registration?.remove() }
        }
    }

    private static let halfDay = 12.0 * 60 * 60 * 1000

    private var config: RemoteConfig? {
        FirebaseApp.app() == nil ? nil : RemoteConfig.remoteConfig()
    }

    private func configured() throws(FirebaseRemoteConfigError) -> RemoteConfig {
        guard let config else { throw .notConfigured }
        return config
    }

    private func reason(_ error: Error) -> FirebaseRemoteConfigError {
        let error = error as NSError
        if error.domain == RemoteConfigErrorDomain,
            error.code == RemoteConfigError.throttled.rawValue
        {
            let end = error.userInfo[RemoteConfigThrottledEndTimeInSecondsKey] as? Double
            return .rateLimited(retryAt: end.map { $0 * 1000 })
        }
        // Firebase puts the system's error below its own.
        var cause: NSError? = error
        while let one = cause {
            if one.domain == NSURLErrorDomain { return .network(message: one.localizedDescription) }
            cause = one.userInfo[NSUnderlyingErrorKey] as? NSError
        }
        return .failed(message: error.localizedDescription)
    }

    /// Configures Firebase from `ios.infoPlist`, unless the app or another module did.
    @MainActor
    private static func startFirebase() {
        func setting(_ key: String) -> String? {
            (Bundle.main.object(forInfoDictionaryKey: key) as? String).flatMap {
                $0.isEmpty ? nil : $0
            }
        }
        guard FirebaseApp.app() == nil, let appID = setting("FirebaseAppID"),
            let senderID = setting("FirebaseSenderID"), let apiKey = setting("FirebaseAPIKey"),
            let projectID = setting("FirebaseProjectID")
        else { return }
        let options = FirebaseOptions(googleAppID: appID, gcmSenderID: senderID)
        options.apiKey = apiKey
        options.projectID = projectID
        FirebaseApp.configure(options: options)
    }
}
