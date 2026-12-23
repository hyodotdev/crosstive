import AVFoundation
import CrosstiveRuntime
import Foundation

/// The Swift implementation of the Audio module. Apple TV plays but does not record.
final class AudioModule: AudioSpec, @unchecked Sendable {
    /// Guards everything that changes.
    private let lock = NSLock()
    private var sounds: [UInt32: LoadedSound] = [:]
    private var nextSound: UInt32 = 1
    private let session = Session()
    private let controls: Controls
    private let playback = Broadcast<PlaybackStatus>()
    private let failures = Broadcast<PlaybackFailure>()
    #if os(iOS)
        /// The recording that `stopRecording` returns.
        private var recorder: Recorder?
        private var listener: Listener?
        private let progress = Broadcast<RecordingProgress>()
        private let interruptions = Broadcast<RecordingInterruption>()
        private let heardSounds = Broadcast<HeardSound>()
        private let listeningEnds = Broadcast<ListeningInterruption>()
    #endif

    init() {
        let session = session
        controls = Controls { sound in
            // The system already chose the app's sound.
            try? session.activate()
            sound.play()
        }
        session.watch { [weak self] change in
            switch change {
            case .ended: self?.interrupt()
            case .mayResume: self?.resume()
            }
        }
    }

    private func interrupt() {
        for sound in lock.withLock({ Array(sounds.values) }) { sound.interrupt() }
        #if os(iOS)
            let message = "A call or another app took the microphone."
            lock.withLock { recorder }?.interrupt(message)
            endListening(message)
        #endif
    }

    /// Goes on with the sounds that the interruption paused.
    private func resume() {
        let waiting = lock.withLock { sounds.values.filter(\.waitsForCall) }
        guard !waiting.isEmpty, (try? session.activate()) != nil else { return }
        for sound in waiting { sound.play() }
    }

    #if os(iOS)
        func requestRecordingPermission() async throws(AudioError) -> MicrophoneAccess {
            guard #available(iOS 17.0, *) else {
                return await withCheckedContinuation { continuation in
                    AVAudioSession.sharedInstance().requestRecordPermission {
                        continuation.resume(returning: $0 ? .granted : .denied)
                    }
                }
            }
            return await AVAudioApplication.requestRecordPermission() ? .granted : .denied
        }

        func recordingPermission() async throws(AudioError) -> MicrophoneAccess {
            guard #available(iOS 17.0, *) else {
                return switch AVAudioSession.sharedInstance().recordPermission {
                case .granted: .granted
                case .undetermined: .notAsked
                default: .denied
                }
            }
            return switch AVAudioApplication.shared.recordPermission {
            case .granted: .granted
            case .undetermined: .notAsked
            default: .denied
            }
        }

        func microphones() async throws(AudioError) -> [Microphone] {
            try session.available()
        }

        func startRecording(options: RecordingOptions?) async throws(AudioError) {
            guard try await recordingPermission() == .granted else { throw .permissionDenied }
            try record(options)
        }

        private func record(_ options: RecordingOptions?) throws(AudioError) {
            lock.lock()
            defer { lock.unlock() }
            guard recorder == nil else { throw .busy }
            recorder = try Recorder(options, session: session, progress: progress) {
                [interruptions] in interruptions.send($0)
            }
        }

        func pauseRecording() async throws(AudioError) {
            try running().pause()
        }

        func resumeRecording() async throws(AudioError) {
            try running().resume()
        }

        private func running() throws(AudioError) -> Recorder {
            guard let recorder = lock.withLock({ recorder }) else { throw .notRecording }
            return recorder
        }

        private func takeRecorder() -> Recorder? {
            lock.withLock {
                defer { recorder = nil }
                return recorder
            }
        }

        func stopRecording() async throws(AudioError) -> Recording {
            guard let recorder = takeRecorder() else { throw .notRecording }
            let recording = await recorder.stop()
            await progress.delivered()
            return recording
        }

        func recordingProgress() -> AsyncStream<RecordingProgress> {
            progress.stream()
        }

        func recordingInterrupted() -> AsyncStream<RecordingInterruption> {
            interruptions.stream()
        }

        func startListening(options: ListeningOptions?) async throws(AudioError) {
            guard try await recordingPermission() == .granted else { throw .permissionDenied }
            try listen(options)
        }

        private func listen(_ options: ListeningOptions?) throws(AudioError) {
            lock.lock()
            defer { lock.unlock() }
            guard listener == nil else { throw .busy }
            listener = try Listener(options, session: session, heard: heardSounds) {
                [weak self] in self?.endListening($0)
            }
        }

        func stopListening() async throws(AudioError) {
            guard takeListener() else { return }
            await heardSounds.delivered()
        }

        private func takeListener() -> Bool {
            let listener = lock.withLock {
                defer { self.listener = nil }
                return self.listener
            }
            listener?.stop()
            return listener != nil
        }

        private func endListening(_ message: String) {
            if takeListener() { listeningEnds.send(ListeningInterruption(message: message)) }
        }

        func heard() -> AsyncStream<HeardSound> {
            heardSounds.stream()
        }

        func listeningInterrupted() -> AsyncStream<ListeningInterruption> {
            listeningEnds.stream()
        }
    #endif

    func load(uri: String) async throws(AudioError) -> Sound {
        try await loadTracks(tracks: [
            Track(uri: uri, title: nil, artist: nil, album: nil, artwork: nil)
        ])
    }

    func loadTracks(tracks: [Track]) async throws(AudioError) -> Sound {
        guard let first = tracks.first else { throw .noSuchTrack }
        let (asset, duration) = try await LoadedSound.open(first.uri)
        let id = lock.withLock {
            defer { nextSound += 1 }
            return nextSound
        }
        let sound = LoadedSound(id: id, tracks: tracks, first: asset) {
            [weak self] status, isTick in
            self?.changed(id, status, isTick)
        } failed: { [failures] in
            failures.send($0)
        }
        lock.withLock { sounds[id] = sound }
        return Sound(id: id, duration: duration)
    }

    private func changed(_ id: UInt32, _ status: PlaybackStatus, _ isTick: Bool) {
        guard let sound = lock.withLock({ sounds[id] }) else { return }
        playback.send(status)
        if isTick { return }
        controls.update(sound, status)
        restIfSilent()
    }

    /// Lets other apps go on once no sound plays. A sound with controls keeps its place there
    /// while it is paused.
    private func restIfSilent() {
        let all = lock.withLock { Array(sounds.values) }
        if controls.shown == nil, !all.contains(where: { $0.status().playing }) {
            session.release()
        }
    }

    func addTracks(sound: UInt32, tracks: [Track], position: UInt32?) throws(AudioError) {
        try find(sound).add(tracks, at: position)
    }

    func removeTrack(sound: UInt32, track: UInt32) throws(AudioError) {
        try find(sound).remove(track)
    }

    func skipTo(sound: UInt32, track: UInt32) throws(AudioError) {
        try find(sound).skip(to: track)
    }

    func play(sound: UInt32) throws(AudioError) {
        let sound = try findPlayable(sound)
        try session.activate()
        sound.play()
    }

    func pause(sound: UInt32) throws(AudioError) {
        try find(sound).pause()
    }

    func seek(sound: UInt32, seconds: Double) throws(AudioError) {
        let sound = try findPlayable(sound)
        sound.seek(to: seconds)
        controls.update(sound, sound.status())
    }

    func adjust(sound: UInt32, options: PlaybackOptions) throws(AudioError) {
        let sound = try find(sound)
        sound.adjust(options)
        controls.update(sound, sound.status())
    }

    func status(sound: UInt32) throws(AudioError) -> PlaybackStatus {
        try find(sound).status()
    }

    func unload(sound: UInt32) {
        guard let sound = lock.withLock({ sounds.removeValue(forKey: sound) }) else { return }
        if controls.shown === sound { controls.hide() }
        sound.close()
        restIfSilent()
    }

    func setMode(mode: AudioMode) {
        session.setMode(mode)
    }

    func showControls(sound: UInt32, options: ControlOptions?) throws(AudioError) {
        controls.show(try find(sound), options)
    }

    func hideControls() {
        controls.hide()
        restIfSilent()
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
            takeRecorder()?.discard()
            _ = takeListener()
        #endif
        lock.withLock { Array(sounds.keys) }.forEach(unload)
    }

    private func find(_ sound: UInt32) throws(AudioError) -> LoadedSound {
        guard let sound = lock.withLock({ sounds[sound] }) else { throw .notLoaded }
        return sound
    }

    /// A track that failed has to be loaded again.
    private func findPlayable(_ sound: UInt32) throws(AudioError) -> LoadedSound {
        let sound = try find(sound)
        try sound.requirePlayable()
        return sound
    }
}
