import AVFoundation
import CrosstiveRuntime

/// The app's audio session as videos use it. Every video that starts sound sets
/// the `playback` category with its `audioMix` and activates the session, so the
/// last one to start decides. When the last video with sound stops after one
/// of them ducked other apps, the session ducks nobody any more.
@MainActor
enum PlaybackSession {
    private static let queue = DispatchQueue(label: "io.github.hyodotdev.crosstive.video.session")
    private static var holders = 0
    private static var ducked = false
    private static var last = VideoAudioMix.solo
    private static let waits: Void = AudioUse.microphone.whenEnded {
        Task { @MainActor in if holders > 0 { start() } }
    }

    /// A video starts sound. Pair each call with one `release`.
    static func hold(_ mix: VideoAudioMix) {
        holders += 1
        ducked = ducked || mix == .duck
        last = mix
        _ = waits
        AudioUse.sound.begin(queue)
        start()
    }

    private static func start() {
        let options: AVAudioSession.CategoryOptions =
            switch last {
            case .solo: []
            case .mix: [.mixWithOthers]
            case .duck: [.duckOthers]
            }
        // Activating can block while the system switches routes.
        queue.async {
            let session = AVAudioSession.sharedInstance()
            // This category has no microphone, so it waits until nobody in the app listens.
            if !AudioUse.microphone.isOn {
                try? session.setCategory(.playback, mode: .moviePlayback, options: options)
            }
            try? session.setActive(true)
        }
    }

    /// A video that called `hold` stopped its sound.
    static func release() {
        holders -= 1
        guard holders == 0 else { return }
        AudioUse.sound.end(queue)
        guard ducked else { return }
        ducked = false
        queue.async {
            // Whoever listens gives other apps their sound back.
            guard !AudioUse.microphone.isOn else { return }
            let session = AVAudioSession.sharedInstance()
            if session.isOtherAudioPlaying {
                try? session.setActive(false, options: .notifyOthersOnDeactivation)
            } else if session.mode == .moviePlayback, session.categoryOptions.contains(.duckOthers)
            {
                // Deactivating would stop the app's other sounds; this spares music that starts later.
                try? session.setCategory(
                    .playback, mode: .moviePlayback, options: .mixWithOthers)
            }
        }
    }
}
