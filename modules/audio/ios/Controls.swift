import CrosstiveRuntime
import MediaPlayer
import UIKit

/// The controls of the system: on the lock screen, in Control Center, on a headset, and in a car.
/// They show one sound at a time.
final class Controls: @unchecked Sendable {
    private let play: @Sendable (LoadedSound) -> Void
    private let lock = NSLock()
    private var sound: LoadedSound?
    private var targets: [(MPRemoteCommand, Any)] = []
    /// The picture of the track, by its URI.
    private var artwork: (uri: String, picture: MPMediaItemArtwork?)?

    private var center: MPNowPlayingInfoCenter { MPNowPlayingInfoCenter.default() }

    init(play: @escaping @Sendable (LoadedSound) -> Void) { self.play = play }

    var shown: LoadedSound? { lock.withLock { sound } }

    func show(_ sound: LoadedSound, _ options: ControlOptions?) {
        hide()
        lock.withLock {
            self.sound = sound
            targets = Self.targets(for: sound, skipMs: options?.skipMs, play: play)
        }
        update(sound, sound.status())
    }

    func hide() {
        let old = lock.withLock {
            defer {
                targets = []
                sound = nil
                artwork = nil
            }
            return targets
        }
        guard !old.isEmpty else { return }
        for (command, target) in old {
            command.removeTarget(target)
            command.isEnabled = false
        }
        center.nowPlayingInfo = nil
    }

    private static func targets(
        for sound: LoadedSound, skipMs: Double?,
        play: @escaping @Sendable (LoadedSound) -> Void
    ) -> [(MPRemoteCommand, Any)] {
        let commands = MPRemoteCommandCenter.shared()
        func on(
            _ command: MPRemoteCommand, _ act: @escaping @Sendable (MPRemoteCommandEvent) -> Void
        ) -> (MPRemoteCommand, Any) {
            command.isEnabled = true
            let target = command.addTarget { event in
                act(event)
                return .success
            }
            return (command, target)
        }
        var targets = [
            on(commands.playCommand) { _ in play(sound) },
            on(commands.pauseCommand) { _ in sound.pause() },
            on(commands.togglePlayPauseCommand) { _ in
                if sound.status().playing { sound.pause() } else { play(sound) }
            },
            on(commands.changePlaybackPositionCommand) { event in
                guard let event = event as? MPChangePlaybackPositionCommandEvent else { return }
                sound.seek(to: event.positionTime)
            },
        ]
        if let seconds = skipMs.map({ $0 / 1000 }), seconds > 0 {
            for (command, sign) in [
                (commands.skipBackwardCommand, -1.0), (commands.skipForwardCommand, 1.0),
            ] {
                command.preferredIntervals = [NSNumber(value: seconds)]
                targets.append(
                    on(command) { _ in
                        sound.seek(to: sound.status().positionMs / 1000 + sign * seconds)
                    })
            }
        } else {
            targets.append(on(commands.nextTrackCommand) { _ in sound.skipToNext() })
            targets.append(on(commands.previousTrackCommand) { _ in sound.skipToPrevious() })
        }
        return targets
    }

    /// Shows what changed. The system counts the seconds itself.
    func update(_ sound: LoadedSound, _ status: PlaybackStatus) {
        guard shown === sound else { return }
        let track = sound.track
        var info: [String: Any] = [
            MPMediaItemPropertyTitle: track.title ?? Self.appName,
            MPMediaItemPropertyPlaybackDuration: (status.durationMs ?? 0) / 1000,
            MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue,
            MPNowPlayingInfoPropertyIsLiveStream: status.durationMs == nil && status.playing
                && !status.waiting,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: status.positionMs / 1000,
            MPNowPlayingInfoPropertyDefaultPlaybackRate: sound.speed,
            MPNowPlayingInfoPropertyPlaybackRate:
                status.playing && !status.waiting ? sound.speed : 0,
        ]
        info[MPMediaItemPropertyArtist] = track.artist
        info[MPMediaItemPropertyAlbumTitle] = track.album
        if let uri = track.artworkUri {
            if let known = lock.withLock({ artwork }), known.uri == uri {
                info[MPMediaItemPropertyArtwork] = known.picture
            } else {
                loadArtwork(uri, for: sound)
            }
        }
        center.nowPlayingInfo = info
        #if os(tvOS)
            center.playbackState = status.playing ? .playing : .paused
        #endif
        let commands = MPRemoteCommandCenter.shared()
        let hasTracks = lock.withLock {
            targets.contains { $0.0 === commands.nextTrackCommand }
        }
        if hasTracks { commands.nextTrackCommand.isEnabled = sound.hasNext }
    }

    private func loadArtwork(_ uri: String, for sound: LoadedSound) {
        lock.withLock { artwork = (uri, nil) }
        Task { [weak self] in
            guard let url = URL(string: uri),
                let (data, _) = try? await URLSession.shared.data(from: url),
                let picture = UIImage(data: data), let self
            else { return }
            let isCurrent = self.lock.withLock {
                guard self.artwork?.uri == uri else { return false }
                // The system asks for it on a thread of its own.
                self.artwork?.picture = MPMediaItemArtwork(boundsSize: picture.size) {
                    @Sendable _ in picture
                }
                return true
            }
            if isCurrent { self.update(sound, sound.status()) }
        }
    }

    private static var appName: String {
        let info = Bundle.main.infoDictionary
        return info?["CFBundleDisplayName"] as? String ?? info?["CFBundleName"] as? String ?? ""
    }
}
