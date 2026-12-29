import AVFoundation
import MediaPlayer
import UIKit

/// What the system's controls ask a video to do.
@MainActor
protocol NowPlayingSource: AnyObject {
    var nowPlayingStatus: NowPlayingStatus { get }
    func playFromControls()
    func pauseFromControls()
    func seek(to seconds: Double)
}

/// Where a video is, for the clock in the system's controls.
struct NowPlayingStatus {
    let position: Double
    /// `0` for a live stream.
    let duration: Double
    let speed: Double
    let isPlaying: Bool
    /// Whether it plays or waits for more to load.
    let isStarted: Bool
}

/// The system's controls for one video: on the lock screen, in Control Center, on a headset, and in
/// a car. They belong to the video that started last.
@MainActor
final class NowPlaying {
    private static weak var current: NowPlaying?

    private weak var source: NowPlayingSource?
    /// The `MPNowPlayingSession`, which keeps this video apart from the app's other sounds.
    private let session: AnyObject?
    private let center: MPNowPlayingInfoCenter
    private let commands: MPRemoteCommandCenter
    private var targets: [(MPRemoteCommand, Any)] = []
    private var details: VideoDetails
    private var artwork: MPMediaItemArtwork?
    private var artworkTask: Task<Void, Never>?

    init(player: AVPlayer, details: VideoDetails, source: NowPlayingSource) {
        self.source = source
        self.details = details
        if #available(iOS 16.0, tvOS 14.0, *) {
            let session = MPNowPlayingSession(players: [player])
            self.session = session
            center = session.nowPlayingInfoCenter
            commands = session.remoteCommandCenter
        } else {
            session = nil
            center = .default()
            commands = .shared()
        }
        loadArtwork()
    }

    func show(_ details: VideoDetails) {
        guard details != self.details else { return }
        let old = self.details
        self.details = details
        if old.artworkUri != details.artworkUri { loadArtwork() }
        if old.skipMs != details.skipMs, !targets.isEmpty { listen() }
        update()
    }

    /// Tells the system what changed. It counts the seconds itself. A video that `starts` takes the
    /// controls from another one.
    func update(starts: Bool = false) {
        guard let status = source?.nowPlayingStatus else { return }
        if Self.current !== self {
            guard starts || (status.isStarted && Self.current == nil) else { return }
            Self.current?.stopListening()
            Self.current = self
            listen()
        }
        if status.isStarted, #available(iOS 16.0, tvOS 14.0, *) {
            (session as? MPNowPlayingSession)?.becomeActiveIfPossible()
        }
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: details.title,
            MPMediaItemPropertyPlaybackDuration: status.duration,
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.video.rawValue,
            MPNowPlayingInfoPropertyIsLiveStream: status.duration == 0 && status.isPlaying,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: status.position,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: status.speed,
            MPNowPlayingInfoPropertyPlaybackRate: status.isPlaying ? status.speed : 0,
        ]
        info[MPMediaItemPropertyArtist] = details.artist
        info[MPMediaItemPropertyAlbumTitle] = details.album
        info[MPMediaItemPropertyArtwork] = artwork
        center.nowPlayingInfo = info
        #if os(tvOS)
            center.playbackState = status.isStarted ? .playing : .paused
        #endif
    }

    func hide() {
        artworkTask?.cancel()
        guard Self.current === self else { return }
        Self.current = nil
        stopListening()
    }

    private func stopListening() {
        for (command, target) in targets {
            command.removeTarget(target)
            command.isEnabled = false
        }
        targets = []
        center.nowPlayingInfo = nil
    }

    private func listen() {
        for (command, target) in targets {
            command.removeTarget(target)
            command.isEnabled = false
        }
        targets = [
            on(commands.playCommand) { source, _ in source.playFromControls() },
            on(commands.pauseCommand) { source, _ in source.pauseFromControls() },
            on(commands.togglePlayPauseCommand) { source, _ in
                if source.nowPlayingStatus.isStarted {
                    source.pauseFromControls()
                } else {
                    source.playFromControls()
                }
            },
            on(commands.changePlaybackPositionCommand) { source, position in
                if let position { source.seek(to: position) }
            },
        ]
        guard let seconds = details.skipMs.map({ $0 / 1000 }), seconds > 0 else { return }
        for (command, sign) in [
            (commands.skipBackwardCommand, -1.0), (commands.skipForwardCommand, 1.0),
        ] {
            command.preferredIntervals = [NSNumber(value: seconds)]
            targets.append(
                on(command) { source, _ in
                    source.seek(to: source.nowPlayingStatus.position + sign * seconds)
                })
        }
    }

    private func on(
        _ command: MPRemoteCommand,
        _ act: @escaping @MainActor @Sendable (NowPlayingSource, _ position: Double?) -> Void
    ) -> (MPRemoteCommand, Any) {
        command.isEnabled = true
        let target = command.addTarget { [weak self] event in
            let position = (event as? MPChangePlaybackPositionCommandEvent)?.positionTime
            Task { @MainActor in
                if let source = self?.source { act(source, position) }
            }
            return .success
        }
        return (command, target)
    }

    private func loadArtwork() {
        artworkTask?.cancel()
        artwork = nil
        guard let uri = details.artworkUri, let url = URL(string: uri) else { return }
        artworkTask = Task { [weak self] in
            // URLSession also reads `file://` URLs.
            guard let (data, _) = try? await URLSession.shared.data(from: url),
                let picture = UIImage(data: data), !Task.isCancelled, let self
            else { return }
            // The system asks for it on a thread of its own.
            self.artwork = MPMediaItemArtwork(boundsSize: picture.size) { @Sendable _ in picture }
            if Self.current === self { self.update() }
        }
    }
}
