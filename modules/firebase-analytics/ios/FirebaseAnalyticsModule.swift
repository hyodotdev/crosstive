import CrosstiveRuntime
import FirebaseAnalytics
import FirebaseCore
import Foundation

/// The Swift implementation of the FirebaseAnalytics module.
final class FirebaseAnalyticsModule: FirebaseAnalyticsSpec {
    private let measurement = Measurement()

    init() {
        // Analytics starts inside Firebase's configure. The app creates the module at
        // launch on the main thread, so the first open and the session start are counted.
        if Thread.isMainThread {
            MainActor.assumeIsolated { _ = try? measurement.start() }
        } else {
            Task { @MainActor [measurement] in _ = try? measurement.start() }
        }
    }

    func logEvent(name: String, params: [String: Json]?) async throws(FirebaseAnalyticsError) {
        try await measurement.run { () throws(FirebaseAnalyticsError) in
            Analytics.logEvent(name, parameters: try AnalyticsRules.event(name, params ?? [:]))
        }
    }

    func logScreenView(screenName: String, screenClass: String?)
        async throws(FirebaseAnalyticsError)
    {
        try await measurement.run { () throws(FirebaseAnalyticsError) in
            let parameters = try AnalyticsRules.screen(screenName, screenClass)
            Analytics.logEvent(AnalyticsEventScreenView, parameters: parameters)
        }
    }

    func setUserId(id: String?) async throws(FirebaseAnalyticsError) {
        try await measurement.run { () throws(FirebaseAnalyticsError) in
            try AnalyticsRules.userID(id)
            Analytics.setUserID(id)
        }
    }

    func setUserProperties(properties: [String: String?]) async throws(FirebaseAnalyticsError) {
        try await measurement.run { () throws(FirebaseAnalyticsError) in
            try AnalyticsRules.userProperties(properties)
            for (name, value) in properties { Analytics.setUserProperty(value, forName: name) }
        }
    }

    func setDefaultEventParams(params: [String: Json]) async throws(FirebaseAnalyticsError) {
        try await measurement.run { () throws(FirebaseAnalyticsError) in
            Analytics.setDefaultEventParameters(try AnalyticsRules.defaults(params))
        }
    }

    func setSessionTimeout(seconds: Double) async throws(FirebaseAnalyticsError) {
        try await measurement.run { () throws(FirebaseAnalyticsError) in
            try AnalyticsRules.sessionTimeout(seconds)
            Analytics.setSessionTimeoutInterval(seconds)
        }
    }

    func setCollectionEnabled(enabled: Bool) async throws(FirebaseAnalyticsError) {
        try await measurement.run { Analytics.setAnalyticsCollectionEnabled(enabled) }
    }

    func setConsent(consent: AnalyticsConsent) async throws(FirebaseAnalyticsError) {
        let fields: [(ConsentType, Bool?)] = [
            (.analyticsStorage, consent.analyticsStorage), (.adStorage, consent.adStorage),
            (.adUserData, consent.adUserData), (.adPersonalization, consent.adPersonalization),
        ]
        var settings: [ConsentType: ConsentStatus] = [:]
        for case (let type, let granted?) in fields {
            settings[type] = granted ? .granted : .denied
        }
        try await measurement.run {
            // A type left out keeps its state.
            if !settings.isEmpty { Analytics.setConsent(settings) }
        }
    }

    func appInstanceId() async throws(FirebaseAnalyticsError) -> String? {
        try await measurement.run { Analytics.appInstanceID() }
    }

    func sessionId() async throws(FirebaseAnalyticsError) -> Double? {
        try await measurement.run {}
        // Analytics fails the request while there is no session, such as with collection off.
        guard let id = try? await Analytics.sessionID() else { return nil }
        return Double(id)
    }

    func reset() async throws(FirebaseAnalyticsError) {
        try await measurement.run { Analytics.resetAnalyticsData() }
    }
}

/// Starts Firebase once from `Info.plist` and calls Analytics on the main actor, in the
/// order JavaScript called.
@MainActor
private final class Measurement {
    nonisolated init() {}

    /// Configures Firebase unless the app or another module did, which starts Analytics.
    func start() throws(FirebaseAnalyticsError) {
        if FirebaseApp.app() == nil {
            guard let options = Self.options() else { throw .notConfigured }
            FirebaseApp.configure(options: options)
        }
    }

    func run<Value: Sendable>(_ body: () throws(FirebaseAnalyticsError) -> Value)
        throws(FirebaseAnalyticsError) -> Value
    {
        try start()
        return try body()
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
