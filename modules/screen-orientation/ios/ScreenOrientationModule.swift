import CrosstiveRuntime
import UIKit

/// The Swift implementation of the ScreenOrientation module: the orientations the
/// app supports, which the app template's delegates read from `AppEvents`.
final class ScreenOrientationModule: ScreenOrientationSpec {
    private let screen = Screen()

    init() {}

    func orientation() async -> Orientation {
        await screen.orientation()
    }

    func lock(lock: OrientationLock) async throws(ScreenOrientationError) {
        try await screen.lock(lock)
    }

    func supports(lock: OrientationLock) async -> Bool {
        await screen.supports(lock)
    }

    func unlock() async throws(ScreenOrientationError) {
        await screen.unlock()
    }

    func currentLock() async -> OrientationLock? {
        await screen.held
    }

    func changed() -> AsyncStream<OrientationChange> {
        let (stream, continuation) = AsyncStream.makeStream(of: OrientationChange.self)
        let screen = screen
        let id = UUID()
        continuation.onTermination = { _ in Task { @MainActor in screen.stopSending(to: id) } }
        Task { @MainActor in screen.send(to: id, continuation) }
        return stream
    }

    func javaScriptStopped() {
        // Only the JavaScript that is gone could unlock what it locked.
        let screen = screen
        Task { @MainActor in screen.unlock() }
    }
}

/// The lock, the orientation limit it sets on `AppEvents`, and the listeners, on the main thread.
@MainActor
private final class Screen {
    /// The lock JavaScript asked for.
    private(set) var held: OrientationLock?

    /// Counts locks and unlocks, so a lock that fails late does not undo a newer one.
    private var generation = 0

    private var listeners: [UUID: AsyncStream<OrientationChange>.Continuation] = [:]

    /// The orientation sent last, so a geometry change that keeps it is not sent.
    private var last: Orientation?

    /// Ends the system observation that runs while there is a listener.
    private var stopObserving: (() -> Void)?

    /// One for each scene. An observation ends when it is let go.
    private var geometry: [NSKeyValueObservation] = []

    nonisolated init() {}

    func orientation() -> Orientation {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard let scene = Self.foregroundScene() ?? scenes.first else { return .portrait }
        // A scene reports `unknown` only before it is on a screen, where upright is what it shows.
        return Orientation(Self.interfaceOrientation(of: scene)) ?? .portrait
    }

    func lock(_ lock: OrientationLock) async throws(ScreenOrientationError) {
        let (scene, limit, mask) = try Self.target(of: lock)
        let events = AppEvents.shared
        let before = (held, events.interfaceOrientationLimit)
        generation += 1
        let request = generation
        held = lock
        events.interfaceOrientationLimit = limit
        do {
            try await Self.turn(scene, to: mask)
        } catch {
            if generation == request {
                (held, events.interfaceOrientationLimit) = before
                Self.updateControllers(of: scene)
            }
            throw error
        }
        report()
    }

    func supports(_ lock: OrientationLock) -> Bool {
        (try? Self.target(of: lock)) != nil
    }

    func unlock() {
        generation += 1
        held = nil
        guard AppEvents.shared.interfaceOrientationLimit != nil else { return }
        AppEvents.shared.interfaceOrientationLimit = nil
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        for scene in scenes { Self.updateControllers(of: scene) }
        report()
    }

    func send(to id: UUID, _ continuation: AsyncStream<OrientationChange>.Continuation) {
        if listeners.isEmpty {
            last = orientation()
            stopObserving = observe()
        }
        listeners[id] = continuation
    }

    func stopSending(to id: UUID) {
        guard listeners.removeValue(forKey: id) != nil, listeners.isEmpty else { return }
        stopObserving?()
        stopObserving = nil
    }

    private func report() {
        guard !listeners.isEmpty else { return }
        let now = orientation()
        guard now != last else { return }
        last = now
        for continuation in listeners.values {
            continuation.yield(OrientationChange(orientation: now))
        }
    }

    @available(iOS 16, *)
    private func observeGeometry() {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        geometry = scenes.map { scene in
            scene.observe(\.effectiveGeometry) { [weak self] _, _ in
                MainActor.assumeIsolated { self?.report() }
            }
        }
    }

    /// The scene's geometry changes when the interface turns, which `UIDevice` does not report:
    /// the device also turns face up, and the interface stays as a lock holds it.
    private func observe() -> () -> Void {
        if #available(iOS 16, *) {
            observeGeometry()
            // JavaScript may listen before there is a scene, such as after a push.
            let observer = NotificationCenter.default.addObserver(
                forName: UIScene.didActivateNotification, object: nil, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated {
                    self?.observeGeometry()
                    self?.report()
                }
            }
            return { [weak self] in
                NotificationCenter.default.removeObserver(observer)
                self?.geometry = []
            }
        } else {
            let device = UIDevice.current
            device.beginGeneratingDeviceOrientationNotifications()
            let center = NotificationCenter.default
            let observer = center.addObserver(
                forName: UIDevice.orientationDidChangeNotification, object: nil, queue: .main
            ) { [weak self] _ in
                // The window turns in its own observer of this notification, so read after it.
                DispatchQueue.main.async { MainActor.assumeIsolated { self?.report() } }
            }
            return {
                center.removeObserver(observer)
                device.endGeneratingDeviceOrientationNotifications()
            }
        }
    }

    /// The scene to lock, the limit to keep, and the orientations of it that the screen shown now
    /// allows, or why `lock` refuses; changes nothing.
    private static func target(of lock: OrientationLock) throws(ScreenOrientationError)
        -> (UIWindowScene, limit: UIInterfaceOrientationMask, now: UIInterfaceOrientationMask)
    {
        guard let scene = foregroundScene() else { throw .busy }
        // An iPad that shows apps side by side or in windows turns them as the device turns.
        if UIDevice.current.userInterfaceIdiom == .pad,
            Bundle.main.object(forInfoDictionaryKey: "UIRequiresFullScreen") as? Bool != true
        {
            throw .unsupported
        }
        let shown = controllers(of: scene).last?.supportedInterfaceOrientations ?? .all
        let limit = lock.mask.intersection(AppEvents.shared.declaredInterfaceOrientations)
        let mask = limit.intersection(shown)
        guard !mask.isEmpty else { throw .unsupported }
        return (scene, limit, mask)
    }

    /// Asks iOS to apply the new limit, and on iOS 16 and later waits until the screen turned into it.
    private static func turn(_ scene: UIWindowScene, to mask: UIInterfaceOrientationMask)
        async throws(ScreenOrientationError)
    {
        updateControllers(of: scene)
        guard #available(iOS 16, *) else { return }
        guard
            !mask.contains(UIInterfaceOrientationMask(scene.effectiveGeometry.interfaceOrientation))
        else { return }
        if let message = await requestGeometry(of: scene, mask) {
            throw .failed(message: message)
        }
    }

    /// Returns why iOS refused, or `nil` once the screen turned or after two seconds.
    @available(iOS 16, *)
    private static func requestGeometry(of scene: UIWindowScene, _ mask: UIInterfaceOrientationMask)
        async -> String?
    {
        await withCheckedContinuation { (continuation: CheckedContinuation<String?, Never>) in
            let answer = Answer(continuation)
            let observation = scene.observe(\.effectiveGeometry) { scene, _ in
                MainActor.assumeIsolated {
                    let now = UIInterfaceOrientationMask(
                        scene.effectiveGeometry.interfaceOrientation)
                    if mask.contains(now) { answer.give(nil) }
                }
            }
            answer.whenGiven = { observation.invalidate() }
            scene.requestGeometryUpdate(.iOS(interfaceOrientations: mask)) { error in
                let message = error.localizedDescription
                Task { @MainActor in answer.give(message) }
            }
            Task { @MainActor in
                // The screen may turn without a change to report, as when it is face up.
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                answer.give(nil)
            }
        }
    }

    /// Asks the view controllers that decide the orientation to read the limit again.
    private static func updateControllers(of scene: UIWindowScene) {
        if #available(iOS 16, *) {
            for controller in controllers(of: scene) {
                controller.setNeedsUpdateOfSupportedInterfaceOrientations()
            }
        } else {
            attemptRotation()
        }
    }

    /// The root view controller of the key window, then each one it presents.
    private static func controllers(of scene: UIWindowScene) -> [UIViewController] {
        var chain: [UIViewController] = []
        var next = scene.keyWindow?.rootViewController
        while let controller = next {
            chain.append(controller)
            next = controller.presentedViewController
        }
        return chain
    }

    private static func interfaceOrientation(of scene: UIWindowScene) -> UIInterfaceOrientation {
        if #available(iOS 16, *) {
            return scene.effectiveGeometry.interfaceOrientation
        } else {
            return legacyInterfaceOrientation(of: scene)
        }
    }

    @available(iOS, deprecated: 16, message: "Use effectiveGeometry.interfaceOrientation")
    private static func legacyInterfaceOrientation(of scene: UIWindowScene)
        -> UIInterfaceOrientation
    {
        scene.interfaceOrientation
    }

    /// iOS 15 turns the screen into the limit only when the device is held in an allowed way.
    @available(iOS, deprecated: 16, message: "Use setNeedsUpdateOfSupportedInterfaceOrientations()")
    private static func attemptRotation() {
        UIViewController.attemptRotationToDeviceOrientation()
    }

    /// The scene in front, active or not, as under Control Center; `nil` in the background.
    private static func foregroundScene() -> UIWindowScene? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.first { $0.activationState == .foregroundActive }
            ?? scenes.first { $0.activationState == .foregroundInactive }
    }
}

/// The first answer to a geometry request; later ones are dropped.
@MainActor
private final class Answer {
    private var continuation: CheckedContinuation<String?, Never>?
    var whenGiven: (() -> Void)?

    init(_ continuation: CheckedContinuation<String?, Never>) {
        self.continuation = continuation
    }

    func give(_ message: String?) {
        guard let continuation else { return }
        self.continuation = nil
        whenGiven?()
        whenGiven = nil
        continuation.resume(returning: message)
    }
}

extension Orientation {
    /// UIKit names a landscape interface by where its own top is, the opposite side of the device's.
    fileprivate init?(_ interface: UIInterfaceOrientation) {
        switch interface {
        case .portrait: self = .portrait
        case .portraitUpsideDown: self = .portraitDown
        case .landscapeRight: self = .landscapeLeft
        case .landscapeLeft: self = .landscapeRight
        case .unknown: return nil
        @unknown default: return nil
        }
    }
}

extension OrientationLock {
    fileprivate var mask: UIInterfaceOrientationMask {
        switch self {
        case .portrait: .portrait
        case .portraitDown: .portraitUpsideDown
        case .anyPortrait: [.portrait, .portraitUpsideDown]
        case .landscapeLeft: .landscapeRight
        case .landscapeRight: .landscapeLeft
        case .anyLandscape: .landscape
        case .allButDown: .allButUpsideDown
        case .all: .all
        }
    }
}

extension UIInterfaceOrientationMask {
    fileprivate init(_ orientation: UIInterfaceOrientation) {
        self = orientation == .unknown ? [] : Self(rawValue: 1 << orientation.rawValue)
    }
}
