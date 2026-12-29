import ActivityKit
import CrosstiveRuntime
import Foundation
import UIKit

/// Starts, changes, and watches the live activities of the app.
@available(iOS 16.2, *)
final class Activities: @unchecked Sendable {
    typealias Live = Activity<CrosstiveActivity>

    /// Attributes and content together may not be larger.
    private static let largestSize = 4096

    private let removals: Broadcast<RemovedLiveActivity>
    private let tokens: Broadcast<LiveActivityToken>
    private let lock = NSLock()
    /// The system's ids of the ones that are watched, and of the ones the app ended.
    private var watched: Set<String> = []
    private var ended: Set<String> = []
    private var watchesStartToken = false
    private var lastCall = 0
    /// The last call that did its work, by the app's id.
    private var done: [String: Int] = [:]

    init(removals: Broadcast<RemovedLiveActivity>, tokens: Broadcast<LiveActivityToken>) {
        self.removals = removals
        self.tokens = tokens
        running().forEach(watch)
        // A server starts some, also while the app is closed.
        Task { [weak self] in
            for await activity in Live.activityUpdates { self?.watch(activity) }
        }
    }

    func running() -> [Live] {
        // The system may count one that the app ended for a moment longer.
        let ended = lock.withLock { ended }
        return Live.activities.filter {
            $0.activityState != .ended && $0.activityState != .dismissed && !ended.contains($0.id)
        }
    }

    private func find(_ id: String) -> Live? { running().first { $0.attributes.id == id } }

    func start(_ content: LiveActivityContent, _ options: StartOptions)
        async throws(LiveActivitiesError) -> String
    {
        let id = options.id ?? UUID().uuidString
        let call = nextCall()
        let state = try await state(of: content, id: id)
        guard isNewest(call, of: id) else { return id }
        if let activity = find(id) {
            await activity.update(ActivityContent(state: state, staleDate: nil))
            return id
        }
        do {
            let activity = try Live.request(
                attributes: CrosstiveActivity(id: id),
                content: ActivityContent(state: state, staleDate: nil),
                pushType: options.pushIOS == true ? .token : nil)
            watch(activity)
        } catch let error as ActivityAuthorizationError {
            switch error {
            case .denied: throw .permissionDenied
            case .visibility: throw .busy
            case .attributesTooLarge: throw .tooLarge
            case .globalMaximumExceeded, .targetMaximumExceeded: throw .tooMany
            case .unsupported: throw .unavailable
            default: throw .failed(message: error.localizedDescription)
            }
        } catch {
            // Without the entitlement iOS says only "ActivityInput error 0".
            let hint =
                options.pushIOS == true ? " `pushIOS` needs the `aps-environment` entitlement." : ""
            throw .failed(message: error.localizedDescription + hint)
        }
        return id
    }

    func update(_ id: String, _ content: LiveActivityContent, alert: Bool)
        async throws(LiveActivitiesError)
    {
        guard let activity = find(id) else { throw .notFound }
        let call = nextCall()
        let state = try await state(of: content, id: id)
        guard isNewest(call, of: id) else { return }
        await activity.update(
            ActivityContent(state: state, staleDate: nil),
            alertConfiguration: alert
                ? AlertConfiguration(
                    title: "\(content.title)", body: "\(content.text ?? "")", sound: .default)
                : nil)
    }

    func end(_ id: String, _ options: EndOptions) async throws(LiveActivitiesError) {
        let call = nextCall()
        guard let activity = find(id) else {
            // One that is only about to start.
            _ = isNewest(call, of: id)
            return
        }
        var last: ActivityContent<CrosstiveActivity.ContentState>?
        if let content = options.content {
            last = ActivityContent(state: try await state(of: content, id: id), staleDate: nil)
        }
        guard isNewest(call, of: id) else { return }
        lock.withLock { _ = ended.insert(activity.id) }
        let policy: ActivityUIDismissalPolicy =
            last == nil
            ? .immediate
            : options.keepMs.map { .after(Date(timeIntervalSinceNow: $0 / 1000)) } ?? .default
        await activity.end(last, dismissalPolicy: policy)
        Pictures.deleteUnused()
    }

    @available(iOS 17.2, *)
    func watchStartToken() {
        let isFirst = lock.withLock {
            defer { watchesStartToken = true }
            return !watchesStartToken
        }
        guard isFirst else { return }
        Task { [tokens] in
            for await token in Live.pushToStartTokenUpdates {
                tokens.send(LiveActivityToken(id: nil, token: token.hex))
            }
        }
    }

    private func watch(_ activity: Live) {
        guard lock.withLock({ watched.insert(activity.id).inserted }) else { return }
        let id = activity.attributes.id
        Task { [tokens] in
            for await token in activity.pushTokenUpdates {
                tokens.send(LiveActivityToken(id: id, token: token.hex))
            }
        }
        Task { [weak self] in
            for await state in activity.activityStateUpdates
            where state == .ended || state == .dismissed {
                guard let self else { return }
                let byApp = lock.withLock { self.ended.contains(activity.id) }
                if !byApp { removals.send(RemovedLiveActivity(id: id)) }
                return
            }
        }
    }

    private func nextCall() -> Int {
        lock.withLock {
            lastCall += 1
            return lastCall
        }
    }

    /// Lets the last call for an activity win, whichever has its picture first.
    private func isNewest(_ call: Int, of id: String) -> Bool {
        lock.withLock {
            guard call > done[id] ?? 0 else { return false }
            done[id] = call
            return true
        }
    }

    private func state(of content: LiveActivityContent, id: String)
        async throws(LiveActivitiesError) -> CrosstiveActivity.ContentState
    {
        try content.check()
        var image: String?
        if let uri = content.imageUri { image = try await Pictures.store(uri) }
        let state = CrosstiveActivity.ContentState(
            title: content.title, text: content.text, shortText: content.shortText,
            symbolIOS: content.symbolIOS, image: image, progress: content.progress,
            steps: content.steps.map(Int.init), startedAt: content.startedAt,
            endsAt: content.endsAt, color: content.color, url: content.url,
            buttons: content.buttons?.map { .init(title: $0.title, url: $0.url) })
        let size = (try? JSONEncoder().encode(state).count) ?? 0
        guard size + id.utf8.count <= Self.largestSize else { throw .tooLarge }
        return state
    }
}

extension Data {
    fileprivate var hex: String { map { String(format: "%02x", $0) }.joined() }
}

extension LiveActivityContent {
    /// The same rules as `check` in the Kotlin implementation.
    fileprivate func check() throws(LiveActivitiesError) {
        func require(_ holds: Bool, _ message: String) throws(LiveActivitiesError) {
            if !holds { throw .invalidInput(message: message) }
        }
        try require(!title.isEmpty, "`title` is empty.")
        try require(progress.map { (0...1).contains($0) } ?? true, "`progress` goes from 0 to 1.")
        try require(steps.map { (2...12).contains($0) } ?? true, "`steps` goes from 2 to 12.")
        try require(
            color.map { $0.count == 7 && UIColor(hex: $0) != nil } ?? true,
            "`color` is not a `#RRGGBB`.")
        try require((buttons?.count ?? 0) <= 2, "There is room for two buttons.")
        for link in [url].compactMap({ $0 }) + (buttons ?? []).map(\.url) {
            try require(URL(string: link)?.scheme != nil, "`\(link)` is not a URL.")
        }
    }
}
