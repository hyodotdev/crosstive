import CrosstiveRuntime
import Foundation
import UIKit

/// The Swift implementation of the Updates module.
final class UpdatesModule: UpdatesSpec {
    private let settings = UpdateSettings()
    private let store: UpdateStore
    private let updater: Updater?
    private let progressed = Broadcast<UpdateProgress>()
    private let ready = Broadcast<Update>()

    /// Runs while the app launches, before JavaScript starts.
    init() {
        let store = UpdateStore(runtime: settings?.runtime ?? "")
        self.store = store
        updater = settings.map { [progressed] settings in
            Updater(settings: settings, store: store) { progressed.send($0) }
        }
        guard let settings else { return }
        onMain {
            let start = StartWatcher(store: store)
            JavaScriptBundle.chooser = { start.choose() }
            guard settings.isAutomatic else { return }
            start.onFront = { [weak self] in
                guard let self, self.store.canRun else { return }
                Task { await self.getByItself() }
            }
        }
    }

    func running() -> RunningUpdate {
        let update = store.running
        return RunningUpdate(
            source: update == nil ? Self.ownSource : .update,
            update: update.map { Update($0, isDownloaded: true) },
            channel: settings.map { store.channel ?? $0.channel }, runtime: settings?.runtime,
            failedId: store.failedID)
    }

    /// Where the JavaScript comes from when no update runs.
    private static var ownSource: UpdateSource {
        #if DEBUG
            return .development
        #else
            return .builtIn
        #endif
    }

    func check() async throws(UpdatesError) -> Update? {
        let updater = try configured()
        return try await reporting {
            try await updater.newest().map {
                Update($0, isDownloaded: self.store.wants($0).isDownloaded)
            }
        }
    }

    func download() async throws(UpdatesError) -> Update? {
        let updater = try configured()
        return try await reporting { try await self.get(with: updater) }
    }

    func reload() async {
        await MainActor.run {
            // Not the end of a start that failed.
            store.endTrial(passed: false)
            JavaScriptBundle.reload()
        }
    }

    func setChannel(channel: String?) async throws(UpdatesError) {
        _ = try configured()
        if let channel,
            channel.range(of: "^[A-Za-z0-9_-]{1,64}$", options: .regularExpression) == nil
        {
            throw .notConfigured(
                message: "\"\(channel)\" is not a channel; use letters, digits, `-`, and `_`.")
        }
        store.setChannel(channel == settings?.channel ? nil : channel)
    }

    func progress() -> AsyncStream<UpdateProgress> { progressed.stream() }

    func downloaded() -> AsyncStream<Update> { ready.stream() }

    private func get(with updater: Updater) async throws -> Update? {
        guard let (manifest, isNew) = try await updater.downloadNewest() else { return nil }
        let update = Update(manifest, isDownloaded: true)
        await progressed.delivered()
        if isNew { ready.send(update) }
        return update
    }

    /// The app asks for no answer, so an error only goes to the log. It tries again later.
    private func getByItself() async {
        guard let updater else { return }
        do {
            _ = try await get(with: updater)
        } catch {
            NSLog("Crosstive found no update: %@", "\(error)")
        }
    }

    private func configured() throws(UpdatesError) -> Updater {
        guard let updater else {
            throw .notConfigured(
                message: "Add `updates` to crosstive.json and build the app again.")
        }
        return updater
    }

    private func reporting<Value>(
        _ work: () async throws -> Value
    ) async throws(UpdatesError) -> Value {
        do {
            return try await work()
        } catch let error as UpdatesError {
            throw error
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }
}

extension Update {
    init(_ manifest: Manifest, isDownloaded: Bool) {
        self.init(
            id: manifest.id, createdMs: manifest.created, message: manifest.message,
            sizeBytes: Double(manifest.files.reduce(0) { $0 + $1.size }),
            isBuiltIn: manifest.bundle == nil, isDownloaded: isDownloaded)
    }
}

/// Chooses the bundle at each start and watches whether its first screen comes and stays.
@MainActor
private final class StartWatcher {
    private let store: UpdateStore
    /// The app came to the front, for the first time or an hour after the last call.
    var onFront: (() -> Void)?
    private var lastFront = Date.distantPast
    private var started = Date()
    private var hasDrawn = false
    private var trial: Task<Void, Never>?

    private static let betweenChecks: TimeInterval = 60 * 60

    init(store: UpdateStore) {
        self.store = store
        watch(UIApplication.didBecomeActiveNotification) { $0.didBecomeActive() }
        watch(UIApplication.didEnterBackgroundNotification) { $0.didLeave() }
        watch(UIApplication.willTerminateNotification) { $0.didLeave() }
        // React Native posts it when the first view of a root comes on the screen.
        watch(Notification.Name("RCTContentDidAppearNotification")) { $0.didDraw() }
    }

    private func watch(
        _ name: Notification.Name, _ handle: @escaping @MainActor (StartWatcher) -> Void
    ) {
        // Lives as long as the app.
        NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { handle(self) }
        }
    }

    func choose() -> URL? {
        let scenes = UIApplication.shared.connectedScenes
        started = Date()
        hasDrawn = false
        trial?.cancel()
        // Work in the background runs JavaScript without a scene.
        let bundle = store.choose(isVisible: !scenes.isEmpty)
        // iOS may also connect a scene that nobody sees.
        after(UpdateStore.trial) { watcher in
            if UIApplication.shared.applicationState == .background {
                watcher.store.endTrial(passed: false)
            }
        }
        return bundle
    }

    private func didDraw() {
        guard !hasDrawn else { return }
        hasDrawn = true
        after(UpdateStore.trial) { $0.store.endTrial(passed: true) }
    }

    private func didBecomeActive() {
        guard -lastFront.timeIntervalSinceNow >= Self.betweenChecks else { return }
        lastFront = Date()
        onFront?()
    }

    private func didLeave() {
        // Nothing showed for so long that the update, not the user, ended this start.
        if !hasDrawn, -started.timeIntervalSinceNow >= UpdateStore.trial { return }
        trial?.cancel()
        store.endTrial(passed: false)
    }

    private func after(_ seconds: TimeInterval, _ work: @escaping @MainActor (StartWatcher) -> Void)
    {
        trial?.cancel()
        trial = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(seconds * 1_000_000_000))
            guard !Task.isCancelled, let self else { return }
            work(self)
        }
    }
}
