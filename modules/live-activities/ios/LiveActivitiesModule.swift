import ActivityKit
import CrosstiveRuntime
import Foundation

/// The Swift implementation of the LiveActivities module. The extension in
/// `ios-extension/` draws what this hands to the system.
final class LiveActivitiesModule: LiveActivitiesSpec {
    private let removals = Broadcast<RemovedLiveActivity>(waits: true)
    private let tokens = Broadcast<LiveActivityToken>(waits: true)
    /// The `Activities`, from iOS 16.2.
    private let store: (any Sendable)?

    init() {
        if #available(iOS 16.2, *) {
            store = Activities(removals: removals, tokens: tokens)
        } else {
            store = nil
        }
    }

    func permission() async throws(LiveActivitiesError) -> LiveActivityPermission {
        guard #available(iOS 16.2, *) else { throw .unavailable }
        return ActivityAuthorizationInfo().areActivitiesEnabled ? .granted : .denied
    }

    /// iOS asks by itself, below the first live activity.
    func requestPermission() async throws(LiveActivitiesError) -> LiveActivityPermission {
        try await permission()
    }

    func start(content: LiveActivityContent, options: StartOptions)
        async throws(LiveActivitiesError) -> String
    {
        guard #available(iOS 16.2, *), let store = store as? Activities else { throw .unavailable }
        return try await store.start(content, options)
    }

    func update(id: String, content: LiveActivityContent, options: UpdateOptions)
        async throws(LiveActivitiesError)
    {
        guard #available(iOS 16.2, *), let store = store as? Activities else { throw .unavailable }
        try await store.update(id, content, alert: options.alert == true)
    }

    func end(id: String, options: EndOptions) async throws(LiveActivitiesError) {
        guard #available(iOS 16.2, *), let store = store as? Activities else { throw .unavailable }
        try await store.end(id, options)
    }

    func running() async throws(LiveActivitiesError) -> [String] {
        guard #available(iOS 16.2, *), let store = store as? Activities else { throw .unavailable }
        return store.running().map(\.attributes.id)
    }

    func removed() -> AsyncStream<RemovedLiveActivity> { removals.stream() }

    func pushTokenChangedIOS() -> AsyncStream<LiveActivityToken> {
        if #available(iOS 17.2, *), let store = store as? Activities { store.watchStartToken() }
        return tokens.stream()
    }
}
