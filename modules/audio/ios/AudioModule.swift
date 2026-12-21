import AVFoundation
import Foundation

/// The Swift implementation of the Audio module. Apple TV plays but does not record.
final class AudioModule: AudioSpec {
    private let lock = NSLock()
    #if os(iOS)
        /// The recording that `stopRecording` returns.
        private var recorder: AVAudioRecorder?
        /// Runs while the microphone does: an interruption ends it before `recorder`.
        private var recordingTicker: Task<Void, Never>?
        /// Seconds recorded. A recorder that stopped reports none.
        private var recordedDuration = 0.0
        private let interruptions = Broadcast<RecordingInterruption>()
    #endif
    private var sounds: [UInt32: Entry] = [:]
    private var nextSound: UInt32 = 1
    private let progress = Broadcast<RecordingProgress>()
    private let playback = Broadcast<PlaybackStatus>()
    private let failures = Broadcast<PlaybackFailure>()

    /// A loaded sound and what watches it.
    private final class Entry {
        let player: AVPlayer
        let duration: Double
        var finished = false
        /// Where a seek that has not landed yet is going.
        var target: Double?
        /// Why the sound cannot play any more.
        var failure: String?
        var observers: [NSObjectProtocol] = []
        var statusObservation: NSKeyValueObservation?
        var ticks: Any?

        init(player: AVPlayer, duration: Double) {
            self.player = player
            self.duration = duration
        }
    }

    init() {
        #if os(iOS)
            NotificationCenter.default.addObserver(
                forName: Self.interruption, object: nil, queue: nil
            ) { [weak self] notification in
                guard Self.interruptionBegan(notification), let self,
                    let recorder = self.lock.withLock({ self.recorder })
                else { return }
                self.interrupt(recorder, message: "A call or another app took the microphone.")
            }
        #endif
    }

    #if os(iOS)
        func requestRecordingPermission() async throws(AudioError) -> Bool {
            guard #available(iOS 17.0, *) else {
                return await withCheckedContinuation { continuation in
                    AVAudioSession.sharedInstance().requestRecordPermission {
                        continuation.resume(returning: $0)
                    }
                }
            }
            return await AVAudioApplication.requestRecordPermission()
        }

        func startRecording() async throws(AudioError) {
            guard Self.recordingAllowed else { throw .permissionDenied }
            try activateSession()
            let url = FileManager.default.temporaryDirectory
                .appendingPathComponent("recording-\(UUID().uuidString).m4a")
            let settings: [String: Any] = [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: 44_100,
                AVNumberOfChannelsKey: 1,
            ]
            let recorder: AVAudioRecorder
            do {
                recorder = try AVAudioRecorder(url: url, settings: settings)
            } catch {
                throw .failed(message: error.localizedDescription)
            }
            recorder.isMeteringEnabled = true
            // One step under the lock, so a stop sees a recorder that runs or none.
            let failure: AudioError? = lock.withLock {
                guard self.recorder == nil else { return .busy }
                guard recorder.record() else {
                    return .failed(message: "The microphone did not start.")
                }
                self.recorder = recorder
                recordedDuration = 0
                recordingTicker = reportProgress(of: recorder)
                return nil
            }
            if let failure { throw failure }
        }

        private func reportProgress(of recorder: AVAudioRecorder) -> Task<Void, Never> {
            Task { [weak self] in
                while true {
                    try? await Task.sleep(nanoseconds: 100_000_000)
                    guard let self, !Task.isCancelled else { return }
                    guard recorder.isRecording else {
                        self.interrupt(recorder, message: "The system stopped the microphone.")
                        return
                    }
                    let duration = recorder.currentTime
                    self.lock.withLock { self.recordedDuration = duration }
                    recorder.updateMeters()
                    // Average power is in decibels, 0 at full scale.
                    let level = pow(10, recorder.averagePower(forChannel: 0) / 20)
                    self.progress.yield(
                        RecordingProgress(duration: duration, level: min(max(level, 0), 1))
                    )
                }
            }
        }

        /// Ends the recording and keeps its file for `stopRecording`.
        private func interrupt(_ recorder: AVAudioRecorder, message: String) {
            let duration: Double? = lock.withLock {
                guard self.recorder === recorder, let ticker = recordingTicker else { return nil }
                ticker.cancel()
                recordingTicker = nil
                return recordedDuration
            }
            guard let duration else { return }
            recorder.stop()
            interruptions.yield(RecordingInterruption(duration: duration, message: message))
        }

        private func takeRecorder() -> AVAudioRecorder? {
            lock.withLock {
                defer { recorder = nil }
                recordingTicker?.cancel()
                recordingTicker = nil
                return recorder
            }
        }

        func stopRecording() async throws(AudioError) -> Recording {
            guard let recorder = takeRecorder() else { throw .notRecording }
            let duration =
                recorder.isRecording
                ? recorder.currentTime : lock.withLock { recordedDuration }
            recorder.stop()
            return Recording(uri: recorder.url.absoluteString, duration: duration)
        }

        func recordingProgress() -> AsyncStream<RecordingProgress> {
            progress.stream()
        }

        func recordingInterrupted() -> AsyncStream<RecordingInterruption> {
            interruptions.stream()
        }
    #endif

    func load(uri: String) async throws(AudioError) -> Sound {
        guard let url = URL(string: uri), url.scheme != nil else {
            throw .cannotLoad(message: "\(uri) is not a URL.")
        }
        let asset = AVURLAsset(url: url)
        let duration: Double
        do {
            guard try await asset.load(.isPlayable) else {
                throw AudioError.cannotLoad(message: "\(uri) is not a sound this device plays.")
            }
            // A live stream has no length.
            let seconds = try await asset.load(.duration).seconds
            duration = seconds.isFinite ? seconds : 0
        } catch let error as AudioError {
            throw error
        } catch {
            throw .cannotLoad(message: error.localizedDescription)
        }
        let player = AVPlayer(playerItem: AVPlayerItem(asset: asset))
        let entry = Entry(player: player, duration: duration)
        let id = lock.withLock {
            defer { nextSound += 1 }
            sounds[nextSound] = entry
            return nextSound
        }
        observe(entry, id: id)
        entry.ticks = player.addPeriodicTimeObserver(
            forInterval: CMTime(seconds: 0.25, preferredTimescale: 600),
            queue: .main
        ) { [weak self, weak entry] _ in
            guard let self, let entry, entry.player.rate > 0 else { return }
            self.playback.yield(self.status(of: entry, id: id))
        }
        return Sound(id: id, duration: duration)
    }

    private func observe(_ entry: Entry, id: UInt32) {
        let center = NotificationCenter.default
        let item = entry.player.currentItem
        entry.observers = [
            center.addObserver(
                forName: AVPlayerItem.didPlayToEndTimeNotification, object: item, queue: nil
            ) { [weak self, weak entry] _ in
                guard let self, let entry else { return }
                entry.finished = true
                self.playback.yield(self.status(of: entry, id: id))
            },
            center.addObserver(
                forName: AVPlayerItem.failedToPlayToEndTimeNotification, object: item, queue: nil
            ) { [weak self, weak entry] notification in
                guard let self, let entry else { return }
                let key = AVPlayerItemFailedToPlayToEndTimeErrorKey
                self.fail(entry, id: id, error: notification.userInfo?[key] as? Error)
            },
            center.addObserver(
                forName: AVPlayer.rateDidChangeNotification, object: entry.player, queue: nil
            ) { [weak self, weak entry] notification in
                // A call pauses the player without `pause`.
                let key = AVPlayer.rateDidChangeReasonKey
                guard let self, let entry,
                    notification.userInfo?[key] as? AVPlayer.RateDidChangeReason
                        == .audioSessionInterrupted
                else { return }
                self.playback.yield(self.status(of: entry, id: id))
            },
        ]
        entry.statusObservation = item?.observe(\.status) { [weak self, weak entry] item, _ in
            guard let self, let entry, item.status == .failed else { return }
            self.fail(entry, id: id, error: item.error)
        }
    }

    /// Reports the first failure; the player may report one problem twice.
    private func fail(_ entry: Entry, id: UInt32, error: Error?) {
        let message = error?.localizedDescription ?? "The player stopped."
        let isFirst = lock.withLock {
            defer { entry.failure = entry.failure ?? message }
            return entry.failure == nil
        }
        guard isFirst else { return }
        entry.player.pause()
        playback.yield(status(of: entry, id: id))
        failures.yield(PlaybackFailure(sound: id, message: message))
    }

    func play(sound: UInt32) throws(AudioError) {
        let entry = try findPlayable(sound)
        try activateSession()
        if entry.finished { move(entry, to: 0) }
        entry.player.play()
        playback.yield(status(of: entry, id: sound))
    }

    func pause(sound: UInt32) throws(AudioError) {
        let entry = try find(sound)
        entry.player.pause()
        playback.yield(status(of: entry, id: sound))
    }

    func seek(sound: UInt32, seconds: Double) throws(AudioError) {
        // The player raises an exception for a time that is not a number.
        move(try findPlayable(sound), to: seconds.isFinite ? max(seconds, 0) : 0)
    }

    private func move(_ entry: Entry, to seconds: Double) {
        entry.finished = false
        entry.target = seconds
        entry.player.seek(
            to: CMTime(seconds: seconds, preferredTimescale: 600),
            toleranceBefore: .zero,
            toleranceAfter: .zero
        ) { [weak entry] _ in
            // A later seek has its own target.
            if entry?.target == seconds { entry?.target = nil }
        }
    }

    func status(sound: UInt32) throws(AudioError) -> PlaybackStatus {
        status(of: try find(sound), id: sound)
    }

    func unload(sound: UInt32) {
        guard let entry = lock.withLock({ sounds.removeValue(forKey: sound) }) else { return }
        entry.player.pause()
        entry.observers.forEach(NotificationCenter.default.removeObserver)
        entry.statusObservation?.invalidate()
        if let ticks = entry.ticks { entry.player.removeTimeObserver(ticks) }
    }

    func playbackChanged() -> AsyncStream<PlaybackStatus> {
        playback.stream()
    }

    func playbackFailed() -> AsyncStream<PlaybackFailure> {
        failures.stream()
    }

    func javaScriptStopped() {
        #if os(iOS)
            // Only the JavaScript that is gone could ask for the file.
            if let recorder = takeRecorder() {
                recorder.stop()
                recorder.deleteRecording()
            }
        #endif
        lock.withLock { Array(sounds.keys) }.forEach(unload)
    }

    #if os(iOS)
        private static var recordingAllowed: Bool {
            guard #available(iOS 17.0, *) else {
                return AVAudioSession.sharedInstance().recordPermission == .granted
            }
            return AVAudioApplication.shared.recordPermission == .granted
        }

        /// The notification that says the system took the session away.
        private static var interruption: Notification.Name {
            guard #available(iOS 27.0, *) else { return AVAudioSession.interruptionNotification }
            return AVAudioSession.didBecomeInactiveNotification
        }

        private static func interruptionBegan(_ notification: Notification) -> Bool {
            guard #available(iOS 27.0, *) else {
                let type = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
                return type == AVAudioSession.InterruptionType.began.rawValue
            }
            // The app ending its own session is not an interruption.
            let key = AVAudioSession.deactivationContextKey
            let context = notification.userInfo?[key] as? AVAudioSession.DeactivationContext
            return context?.source == .system
        }
    #endif

    /// One session records and plays through the speaker, ignoring the mute
    /// switch. Apple TV only plays. Every start activates it: a phone call or
    /// another library may have ended it since the last one.
    private func activateSession() throws(AudioError) {
        do {
            let session = AVAudioSession.sharedInstance()
            #if os(iOS)
                try session.setCategory(
                    .playAndRecord, options: [.defaultToSpeaker, .allowBluetoothA2DP])
            #else
                try session.setCategory(.playback)
            #endif
            try session.setActive(true)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    private func find(_ sound: UInt32) throws(AudioError) -> Entry {
        guard let entry = lock.withLock({ sounds[sound] }) else { throw .notLoaded }
        return entry
    }

    /// A sound that failed has to be loaded again.
    private func findPlayable(_ sound: UInt32) throws(AudioError) -> Entry {
        let entry = try find(sound)
        if let failure = lock.withLock({ entry.failure }) { throw .failed(message: failure) }
        return entry
    }

    private func status(of entry: Entry, id: UInt32) -> PlaybackStatus {
        let position =
            entry.finished ? entry.duration : entry.target ?? entry.player.currentTime().seconds
        return PlaybackStatus(
            sound: id,
            position: position.isFinite ? position : 0,
            duration: entry.duration,
            playing: entry.player.rate > 0,
            finished: entry.finished
        )
    }
}

/// Sends each value to every stream that is open.
private final class Broadcast<Value: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var continuations: [UUID: AsyncStream<Value>.Continuation] = [:]

    func stream() -> AsyncStream<Value> {
        AsyncStream { continuation in
            let id = UUID()
            lock.withLock { continuations[id] = continuation }
            continuation.onTermination = { [weak self] _ in
                self?.lock.withLock { _ = self?.continuations.removeValue(forKey: id) }
            }
        }
    }

    func yield(_ value: Value) {
        for continuation in lock.withLock({ Array(continuations.values) }) {
            continuation.yield(value)
        }
    }
}
