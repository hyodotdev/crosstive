import UIKit

/// The Swift implementation of the Brightness module: the brightness of the screen the app shows on.
final class BrightnessModule: BrightnessSpec {
    private let screen = Screen()

    init() {}

    func brightness() async throws(BrightnessError) -> Double {
        try await screen.brightness()
    }

    func setBrightness(value: Double) async throws(BrightnessError) {
        try await screen.set(value)
    }

    func restore() async {
        await screen.restore()
    }

    func changed() -> AsyncStream<BrightnessChange> {
        let (stream, continuation) = AsyncStream.makeStream(of: BrightnessChange.self)
        screen.listeners.add(continuation)
        return stream
    }

    func javaScriptStopped() {
        // Only the JavaScript that is gone could restore what it set.
        let screen = screen
        Task { await screen.restore() }
    }
}

/// The brightness the app asked for, and the user's brightness to return to, on the main thread.
@MainActor
private final class Screen {
    let listeners = Listeners()

    /// What `setBrightness` asked for, kept while the app is not active.
    private var target: Double?

    /// The screen the module changed and the user's brightness before, while the app is active.
    private var changed: (screen: UIScreen, brightness: CGFloat)?

    /// The user's brightness on its way back to the screen, which still reads the app's.
    private var returning: (brightness: CGFloat, change: Task<Void, Never>)?

    /// The app-state observations; an iOS 26 token removes its observer when it is released.
    private var observers: [Any] = []

    nonisolated init() {
        Task { @MainActor [weak self] in self?.observeApp() }
    }

    /// iOS keeps an app's brightness after the app leaves, until the device locks.
    private func observeApp() {
        let center = NotificationCenter.default
        if #available(iOS 26, *) {
            observers = [
                center.addObserver(of: UIApplication.self, for: .willResignActive) {
                    [weak self] _ in
                    self?.putBack()
                },
                center.addObserver(of: UIApplication.self, for: .didBecomeActive) { [weak self] _ in
                    self?.applyIfActive()
                },
            ]
        } else {
            observers = [
                center.addObserver(
                    forName: UIApplication.willResignActiveNotification, object: nil, queue: .main
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.putBack() }
                },
                center.addObserver(
                    forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.applyIfActive() }
                },
            ]
        }
    }

    func brightness() throws(BrightnessError) -> Double {
        guard let scene = Self.foregroundScene() else { throw .busy }
        return Double(scene.screen.brightness)
    }

    func set(_ value: Double) async throws(BrightnessError) {
        guard Self.foregroundScene() != nil else { throw .busy }
        // NaN is no brightness, so the screen stays as it is.
        guard !value.isNaN else { return }
        target = min(max(value, 0), 1)
        // While the app is inactive, as under Control Center, it applies when the app is active again.
        await applyIfActive()?.value
    }

    func restore() async {
        target = nil
        await putBack()?.value
    }

    @discardableResult
    private func applyIfActive() -> Task<Void, Never>? {
        guard let target,
            let scene = Self.foregroundScene(),
            scene.activationState == .foregroundActive
        else { return nil }
        if changed == nil {
            changed = (scene.screen, returning?.brightness ?? scene.screen.brightness)
        }
        return change(scene.screen, to: CGFloat(target))
    }

    /// Gives the screen the user's brightness back and keeps `target` for when the app is active again.
    @discardableResult
    private func putBack() -> Task<Void, Never>? {
        guard let changed else { return nil }
        self.changed = nil
        let change = change(changed.screen, to: changed.brightness)
        returning = (changed.brightness, change)
        return Task {
            await change.value
            if returning?.change == change { returning = nil }
        }
    }

    /// Changes the screen at once. The task ends when it reads the new value: iOS answers with the
    /// old one for some milliseconds.
    private func change(_ screen: UIScreen, to brightness: CGFloat) -> Task<Void, Never> {
        screen.brightness = brightness
        return Task {
            for _ in 0..<20 where abs(screen.brightness - brightness) > 0.01 {
                try? await Task.sleep(nanoseconds: 10_000_000)
            }
            listeners.send(Double(screen.brightness))
        }
    }

    /// The active scene, or else one in front but inactive, as under Control Center or a system alert.
    private static func foregroundScene() -> UIWindowScene? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.first { $0.activationState == .foregroundActive }
            ?? scenes.first { $0.activationState == .foregroundInactive }
    }
}

/// The open `changed` streams, and the system observation that runs while there is one. Any thread.
private final class Listeners: @unchecked Sendable {
    private typealias Continuation = AsyncStream<BrightnessChange>.Continuation

    private let lock = NSLock()

    /// Each stream with the value it got last, so a value that did not change is not sent again.
    private var streams: [UUID: (continuation: Continuation, last: Double?)] = [:]

    /// Ends the system observation.
    private var stopObserving: (@Sendable () -> Void)?

    func add(_ continuation: AsyncStream<BrightnessChange>.Continuation) {
        let id = UUID()
        continuation.onTermination = { [weak self] _ in self?.remove(id) }
        lock.withLock {
            streams[id] = (continuation, nil)
            if stopObserving == nil { stopObserving = observe() }
        }
    }

    func send(_ brightness: Double) {
        lock.withLock {
            for (id, stream) in streams where stream.last != brightness {
                stream.continuation.yield(BrightnessChange(brightness: brightness))
                streams[id]?.last = brightness
            }
        }
    }

    private func remove(_ id: UUID) {
        let stop: (@Sendable () -> Void)? = lock.withLock {
            streams[id] = nil
            guard streams.isEmpty else { return nil }
            defer { stopObserving = nil }
            return stopObserving
        }
        stop?()
    }

    /// The user, auto-brightness, and the app all change the screen's brightness.
    private func observe() -> @Sendable () -> Void {
        let center = NotificationCenter.default
        if #available(iOS 26, *) {
            let token = center.addObserver(of: UIScreen.self, for: .brightnessDidChange) {
                [weak self] message in
                self?.send(Double(message.screen.brightness))
            }
            return { center.removeObserver(token) }
        } else {
            // NotificationCenter removes an observer from any thread.
            nonisolated(unsafe) let observer = center.addObserver(
                forName: UIScreen.brightnessDidChangeNotification, object: nil, queue: .main
            ) { [weak self] notification in
                guard let screen = notification.object as? UIScreen else { return }
                MainActor.assumeIsolated { self?.send(Double(screen.brightness)) }
            }
            return { center.removeObserver(observer) }
        }
    }
}
