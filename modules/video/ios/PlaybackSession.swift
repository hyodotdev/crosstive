import AVFoundation

/// The app's audio session as videos use it. Every video that starts sound sets
/// the `playback` category with its `audioMix` and activates the session, so the
/// last one to start decides. When the last video with sound stops after one
/// of them ducked other apps, the session is given back so their sound returns.
@MainActor
enum PlaybackSession {
    private static let queue = DispatchQueue(label: "io.github.hyodotdev.crosstive.video.session")
    private static var holders = 0
    private static var ducked = false

    /// A video starts sound. Pair each call with one `release`.
    static func hold(_ mix: VideoAudioMix) {
        holders += 1
        ducked = ducked || mix == .duck
        let options: AVAudioSession.CategoryOptions =
            switch mix {
            case .solo: []
            case .mix: [.mixWithOthers]
            case .duck: [.duckOthers]
            }
        // Activating can block while the system switches routes.
        queue.async {
            let session = AVAudioSession.sharedInstance()
            try? session.setCategory(.playback, mode: .moviePlayback, options: options)
            try? session.setActive(true)
        }
    }

    /// A video that called `hold` stopped its sound.
    static func release() {
        holders -= 1
        guard holders == 0, ducked else { return }
        ducked = false
        queue.async {
            try? AVAudioSession.sharedInstance().setActive(
                false, options: .notifyOthersOnDeactivation)
        }
    }
}
