import AVFoundation
import CrosstiveRuntime
import UIKit

/// The microphone, while the app listens.
@MainActor
final class Microphone {
    private let engine = AVAudioEngine()
    private var before:
        (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?
    /// Another app played when listening began, which the session then stopped or made quieter.
    private var othersWait = false
    /// A call or a recording of the app went on when listening began.
    private var joined = false
    private var observers: [any NSObjectProtocol] = []

    /// Starts, and gives each piece of sound on a thread of its own. Calls `lost` when a call, a
    /// changed microphone, or leaving the app ends the sound.
    func start(
        _ use: @escaping @Sendable (AVAudioPCMBuffer) -> Void, lost: @escaping @Sendable () -> Void
    ) throws {
        let session = AVAudioSession.sharedInstance()
        before = (session.category, session.mode, session.categoryOptions)
        joined = AudioUse.microphone.isOn(besides: self)
        AudioUse.microphone.begin(self)
        let options = session.categoryOptions
        let mixes =
            session.category == .ambient
            || options.contains(.mixWithOthers) && !options.contains(.duckOthers)
        // While another app plays, the app itself does so only in a session that mixes.
        othersWait = session.isOtherAudioPlaying && !mixes
        try session.setCategory(.playAndRecord, mode: .measurement, options: .duckOthers)
        try session.setActive(true, options: .notifyOthersOnDeactivation)
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0 else {
            throw SpeechRecognitionError.unavailable
        }
        // Xcode 26 does not know the names of iOS 27.
        #if compiler(>=6.4)
            if #available(iOS 27, *) {
                try input.installAudioTap(onBus: 0, bufferSize: 4096, format: format) {
                    buffer, _ in
                    use(AVAudioPCMBuffer(copying: buffer))
                }
            } else {
                input.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
                    use(buffer)
                }
            }
        #else
            input.installTap(onBus: 0, bufferSize: 4096, format: format) { buffer, _ in
                use(buffer)
            }
        #endif
        engine.prepare()
        try engine.start()
        let events: [(Notification.Name, AnyObject?)] = [
            (AVAudioSession.interruptionNotification, nil),
            // Other engines of the app tell this too.
            (.AVAudioEngineConfigurationChange, engine),
            (UIApplication.didEnterBackgroundNotification, nil),
        ]
        observers = events.map { name, sender in
            NotificationCenter.default.addObserver(forName: name, object: sender, queue: nil) {
                // The end of an interruption comes late, maybe after the app listens again.
                let type = $0.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
                if type == AVAudioSession.InterruptionType.ended.rawValue { return }
                lost()
            }
        }
    }

    /// Stops, and leaves the session as the app had it. Deactivating it would stop the app's own
    /// sound for good, so that happens only when another app waits for it.
    func stop() {
        guard let before else { return }
        self.before = nil
        observers.forEach(NotificationCenter.default.removeObserver)
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        defer { AudioUse.microphone.end(self) }
        let session = AVAudioSession.sharedInstance()
        guard !AudioUse.microphone.isOn(besides: self) else {
            // One that went on already gets its session back. One that began since has its own.
            if joined { try? session.setCategory(before.0, mode: before.1, options: before.2) }
            return
        }
        if othersWait { try? session.setActive(false, options: .notifyOthersOnDeactivation) }
        // The mode of a call that has ended meanwhile would look like one that goes on.
        try? session.setCategory(
            before.0, mode: joined ? .default : before.1, options: before.2)
        // Lets the options apply, so that sounds in a session that mixes are not kept quiet.
        if !othersWait { try? session.setActive(true) }
    }
}
