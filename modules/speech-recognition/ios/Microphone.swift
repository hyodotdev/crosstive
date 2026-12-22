import AVFoundation
import UIKit

/// The microphone, while the app listens.
@MainActor
final class Microphone {
    private let engine = AVAudioEngine()
    private var before:
        (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?
    private var observers: [any NSObjectProtocol] = []

    /// Starts, and gives each piece of sound on a thread of its own. Calls `lost` when a call, a
    /// changed microphone, or leaving the app ends the sound.
    func start(
        _ use: @escaping @Sendable (AVAudioPCMBuffer) -> Void, lost: @escaping @Sendable () -> Void
    ) throws {
        let session = AVAudioSession.sharedInstance()
        before = (session.category, session.mode, session.categoryOptions)
        try session.setCategory(.playAndRecord, mode: .measurement, options: .duckOthers)
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0 else {
            throw SpeechRecognitionError.failed(message: "The device has no microphone.")
        }
        if #available(iOS 27, *) {
            try input.installAudioTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
                use(AVAudioPCMBuffer(copying: buffer))
            }
        } else {
            input.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in use(buffer)
            }
        }
        engine.prepare()
        try engine.start()
        observers = [
            AVAudioSession.interruptionNotification, .AVAudioEngineConfigurationChange,
            UIApplication.didEnterBackgroundNotification,
        ].map {
            NotificationCenter.default.addObserver(forName: $0, object: nil, queue: nil) { _ in
                lost()
            }
        }
    }

    /// Stops, and leaves the session as the app had it.
    func stop() {
        guard let before else { return }
        self.before = nil
        observers.forEach(NotificationCenter.default.removeObserver)
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        let session = AVAudioSession.sharedInstance()
        try? session.setActive(false, options: .notifyOthersOnDeactivation)
        try? session.setCategory(before.0, mode: before.1, options: before.2)
    }
}
