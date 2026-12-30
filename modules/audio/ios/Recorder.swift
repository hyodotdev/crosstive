#if os(iOS)
    import AVFoundation
    import CrosstiveRuntime

    /// One recording, from its start to its file.
    final class Recorder: @unchecked Sendable {
        private let session: Session
        private let recorder: AVAudioRecorder
        private let maxDuration: Double?
        private let interrupted: @Sendable (RecordingInterruption) -> Void
        private let lock = NSLock()
        /// Runs while the microphone does: an interruption ends it before the recording is taken.
        private var ticker: Task<Void, Never>?
        private var isPaused = false
        private var isEnded = false
        /// Seconds recorded. A recorder that stopped reports none.
        private var duration = 0.0

        init(
            _ options: RecordingOptions?, session: Session, progress: Broadcast<RecordingProgress>,
            interrupted: @escaping @Sendable (RecordingInterruption) -> Void
        ) throws(AudioError) {
            self.session = session
            self.interrupted = interrupted
            maxDuration = options?.maxDurationMs.map { $0 / 1000 }
            let quality = options?.quality ?? .standard
            let url = FileManager.default.temporaryDirectory
                .appendingPathComponent("recording-\(UUID().uuidString).m4a")
            let user = SessionUser()
            self.user = user
            try session.openMicrophone(options?.microphone, for: user)
            do {
                let isStereo = quality == .high && session.useStereo()
                recorder = try AVAudioRecorder(url: url, settings: quality.settings(isStereo))
            } catch {
                session.closeMicrophone(for: user)
                throw .failed(message: error.localizedDescription)
            }
            recorder.isMeteringEnabled = true
            guard recorder.record() else {
                session.closeMicrophone(for: user)
                throw .failed(message: "The microphone did not start.")
            }
            ticker = report(to: progress)
        }

        private final class SessionUser {}
        private let user: SessionUser

        private func report(to progress: Broadcast<RecordingProgress>) -> Task<Void, Never> {
            Task { [weak self] in
                while true {
                    try? await Task.sleep(nanoseconds: 100_000_000)
                    guard let self, !Task.isCancelled else { return }
                    if self.lock.withLock({ self.isPaused }) { continue }
                    guard self.recorder.isRecording else {
                        // It may have been paused since.
                        if self.lock.withLock({ self.isPaused }) { continue }
                        return self.interrupt("The system stopped the microphone.")
                    }
                    let now: TimeInterval? = self.lock.withLock {
                        // An ended recording is at 0.
                        guard !self.isEnded else { return nil }
                        self.duration = self.recorder.currentTime
                        return self.duration
                    }
                    guard let duration = now else { return }
                    self.recorder.updateMeters()
                    // Average power is in decibels, 0 at full scale.
                    let level = pow(10, self.recorder.averagePower(forChannel: 0) / 20)
                    progress.send(
                        RecordingProgress(
                            durationMs: (duration * 1000).rounded(), level: min(max(level, 0), 1)))
                    if let max = self.maxDuration, duration >= max {
                        return self.interrupt("The recording reached its longest duration.")
                    }
                }
            }
        }

        func pause() {
            lock.withLock {
                guard !isEnded, !isPaused else { return }
                isPaused = true
                recorder.pause()
                duration = recorder.currentTime
            }
        }

        func resume() throws(AudioError) {
            // Nothing to go on with, so other apps keep their sound.
            guard lock.withLock({ isPaused && !isEnded }) else { return }
            // A sound may have changed the session in the meantime.
            try session.activate()
            let isRunning = lock.withLock {
                guard isPaused, !isEnded else { return true }
                isPaused = !recorder.record()
                return !isPaused
            }
            guard isRunning else { throw .failed(message: "The microphone did not start.") }
        }

        /// Ends the recording and keeps its file for `stop`.
        func interrupt(_ message: String) {
            guard end() else { return }
            interrupted(
                RecordingInterruption(durationMs: (duration * 1000).rounded(), message: message))
        }

        /// Stops the microphone the first time.
        private func end() -> Bool {
            let isFirst = lock.withLock {
                guard !isEnded else { return false }
                isEnded = true
                if recorder.isRecording { duration = recorder.currentTime }
                ticker?.cancel()
                recorder.stop()
                return true
            }
            if isFirst { session.closeMicrophone(for: user) }
            return isFirst
        }

        func stop() async -> Recording {
            _ = end()
            await ticker?.value
            return Recording(
                uri: recorder.url.absoluteString, durationMs: (duration * 1000).rounded())
        }

        func discard() {
            _ = end()
            recorder.deleteRecording()
        }
    }

    extension RecordingQuality {
        fileprivate func settings(_ isStereo: Bool) -> [String: Any] {
            let (rate, bits) =
                switch self {
                case .voice: (16_000, 32_000)
                case .standard: (44_100, 96_000)
                case .high: (48_000, isStereo ? 256_000 : 128_000)
                }
            return [
                AVFormatIDKey: kAudioFormatMPEG4AAC,
                AVSampleRateKey: rate,
                AVNumberOfChannelsKey: isStereo ? 2 : 1,
                AVEncoderBitRateKey: bits,
            ]
        }
    }
#endif
