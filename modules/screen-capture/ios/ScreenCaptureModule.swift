import UIKit

/// The Swift implementation of the ScreenCapture module. iOS has no public way to keep
/// content out of a screenshot, so `prevent` covers the app with its launch screen
/// while the app is not active (the app switcher) and while a scene is recorded or mirrored.
final class ScreenCaptureModule: ScreenCaptureSpec {
    private let shield = Shield()

    init() {}

    func prevent(tag: String) async {
        await shield.prevent(tag)
    }

    func allow(tag: String) async {
        await shield.allow(tag)
    }

    func preventedTags() async -> [String] {
        await shield.tags
    }

    func isRecording() async -> Bool {
        await shield.isRecording()
    }

    func capture(options: CaptureOptions) async throws(ScreenCaptureError) -> CapturedImage {
        let picture = try await ViewPicture.draw(options.view)
        guard let pixels = picture.cgImage else {
            throw .failed(message: "There is not enough memory for the picture.")
        }
        let jpeg = options.format == .jpeg
        do {
            let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("crosstive-screen-capture")
            try FileManager.default.createDirectory(
                at: directory, withIntermediateDirectories: true)
            let file = directory.appendingPathComponent(
                "\(UUID().uuidString).\(jpeg ? "jpg" : "png")")
            let quality = options.quality.flatMap { $0.isNaN ? nil : $0 } ?? 0.9
            let data =
                jpeg
                ? ViewPicture.onWhite(picture).jpegData(
                    compressionQuality: CGFloat(min(max(quality, 0), 1)))
                : picture.pngData()
            guard let data else { throw CocoaError(.fileWriteUnknown) }
            try data.write(to: file)
            return CapturedImage(
                uri: file.absoluteString, width: UInt32(pixels.width),
                height: UInt32(pixels.height))
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    func screenshotTaken() -> AsyncStream<Screenshot> {
        stream(of: shield.screenshots)
    }

    func recordingChanged() -> AsyncStream<RecordingChange> {
        stream(of: shield.recordings)
    }

    func javaScriptStopped() {
        // Only the JavaScript that is gone could allow its tags.
        let shield = shield
        Task { @MainActor in shield.allowAll() }
    }

    private func stream<Value: Sendable>(of senders: Senders<Value>) -> AsyncStream<Value> {
        let (stream, continuation) = AsyncStream.makeStream(of: Value.self)
        let id = UUID()
        continuation.onTermination = { _ in Task { @MainActor in senders.remove(id) } }
        Task { @MainActor in senders.add(id, continuation) }
        return stream
    }
}

/// The tags, the cover over each scene, and the capture state, on the main thread.
@MainActor
private final class Shield {
    /// In the order they were prevented.
    private(set) var tags: [String] = []

    let screenshots: Senders<Screenshot>
    let recordings = Senders<RecordingChange> { _ in {} }

    /// The window over each scene while it is covered.
    private var covers: [ObjectIdentifier: UIWindow] = [:]

    /// Scenes whose capture state is followed, and what keeps each observation.
    private var watched: [ObjectIdentifier: Any] = [:]

    /// Between `willResignActive` and `didBecomeActive`, as in the app switcher.
    private var leaving = false

    /// The recording state sent last.
    private var wasRecording = false

    /// The app-state observations; an iOS 26 token removes its observer when it is released.
    private var observers: [Any] = []

    nonisolated init() {
        screenshots = Senders { Self.observeScreenshots($0) }
        Task { @MainActor [weak self] in
            self?.observeApp()
            self?.update()
        }
    }

    private func observeApp() {
        let center = NotificationCenter.default
        if #available(iOS 26, *) {
            observers = [
                center.addObserver(of: UIApplication.self, for: .willResignActive) {
                    [weak self] _ in
                    self?.leave(true)
                },
                center.addObserver(of: UIApplication.self, for: .didBecomeActive) { [weak self] _ in
                    self?.leave(false)
                },
            ]
        } else {
            observers = [
                center.addObserver(
                    forName: UIApplication.willResignActiveNotification, object: nil, queue: .main
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.leave(true) }
                },
                center.addObserver(
                    forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.leave(false) }
                },
            ]
        }
    }

    func prevent(_ tag: String) {
        if !tags.contains(tag) { tags.append(tag) }
        update()
    }

    func allow(_ tag: String) {
        tags.removeAll { $0 == tag }
        update()
    }

    func allowAll() {
        tags.removeAll()
        update()
    }

    func isRecording() -> Bool {
        update()
        return wasRecording
    }

    private func leave(_ leaving: Bool) {
        self.leaving = leaving
        update()
    }

    /// Covers each scene that must not show, uncovers the others, and reports a new recording state.
    private func update() {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        for scene in scenes where watched[ObjectIdentifier(scene)] == nil {
            watched[ObjectIdentifier(scene)] = watch(scene)
        }
        let hidden = leaving || UIApplication.shared.applicationState != .active
        var live: Set<ObjectIdentifier> = []
        for scene in scenes {
            let id = ObjectIdentifier(scene)
            live.insert(id)
            if !tags.isEmpty, hidden || Self.isCaptured(scene) {
                cover(scene)
            } else {
                covers.removeValue(forKey: id)?.isHidden = true
            }
        }
        for id in watched.keys where !live.contains(id) { watched[id] = nil }
        for id in covers.keys where !live.contains(id) {
            covers.removeValue(forKey: id)?.isHidden = true
        }

        let recording = scenes.contains(where: Self.isCaptured)
        if recording != wasRecording {
            wasRecording = recording
            recordings.yield(RecordingChange(recording: recording))
        }
    }

    private func cover(_ scene: UIWindowScene) {
        let id = ObjectIdentifier(scene)
        guard covers[id] == nil else { return }
        let window = UIWindow(windowScene: scene)
        window.windowLevel = .alert + 1
        window.rootViewController = Self.coverController()
        window.isHidden = false
        covers[id] = window
    }

    /// The launch screen, so the app looks as it does while it starts; a plain screen without one.
    private static func coverController() -> UIViewController {
        if let name = Bundle.main.object(forInfoDictionaryKey: "UILaunchStoryboardName") as? String,
            Bundle.main.path(forResource: name, ofType: "storyboardc") != nil,
            let controller = UIStoryboard(name: name, bundle: .main)
                .instantiateInitialViewController()
        {
            return controller
        }
        let controller = UIViewController()
        controller.view.backgroundColor = .systemBackground
        return controller
    }

    /// Follows the scene's capture state, which covers a recording, AirPlay, and a mirrored display.
    private func watch(_ scene: UIWindowScene) -> Any {
        if #available(iOS 17, *) {
            return scene.registerForTraitChanges([UITraitSceneCaptureState.self]) {
                [weak self] (_: UIWindowScene, _: UITraitCollection) in
                self?.update()
            }
        } else {
            return NotificationCenter.default.addObserver(
                forName: UIScreen.capturedDidChangeNotification, object: scene.screen, queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.update() }
            }
        }
    }

    private static func isCaptured(_ scene: UIWindowScene) -> Bool {
        if #available(iOS 17, *) {
            return scene.traitCollection.sceneCaptureState == .active
        } else {
            return legacyIsCaptured(scene)
        }
    }

    @available(iOS, deprecated: 17, message: "Use the sceneCaptureState trait")
    private static func legacyIsCaptured(_ scene: UIWindowScene) -> Bool {
        scene.screen.isCaptured
    }

    private static func observeScreenshots(_ senders: Senders<Screenshot>) -> () -> Void {
        let center = NotificationCenter.default
        if #available(iOS 26, *) {
            let token = center.addObserver(of: UIApplication.self, for: .userDidTakeScreenshot) {
                [weak senders] _ in
                senders?.yield(Screenshot.now())
            }
            return { center.removeObserver(token) }
        } else {
            let observer = center.addObserver(
                forName: UIApplication.userDidTakeScreenshotNotification, object: nil, queue: .main
            ) { [weak senders] _ in
                MainActor.assumeIsolated { senders?.yield(Screenshot.now()) }
            }
            return { center.removeObserver(observer) }
        }
    }
}

/// The open streams of one event, and the system observation that runs while there is one.
@MainActor
private final class Senders<Value: Sendable> {
    private var continuations: [UUID: AsyncStream<Value>.Continuation] = [:]
    private let start: @MainActor @Sendable (Senders<Value>) -> () -> Void
    private var stop: (() -> Void)?

    nonisolated init(start: @escaping @MainActor @Sendable (Senders<Value>) -> () -> Void) {
        self.start = start
    }

    func add(_ id: UUID, _ continuation: AsyncStream<Value>.Continuation) {
        if continuations.isEmpty { stop = start(self) }
        continuations[id] = continuation
    }

    func remove(_ id: UUID) {
        guard continuations.removeValue(forKey: id) != nil, continuations.isEmpty else { return }
        stop?()
        stop = nil
    }

    func yield(_ value: Value) {
        for continuation in continuations.values { continuation.yield(value) }
    }
}

extension Screenshot {
    fileprivate static func now() -> Screenshot {
        Screenshot(takenAt: (Date().timeIntervalSince1970 * 1000).rounded())
    }
}
