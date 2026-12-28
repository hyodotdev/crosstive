import AVFoundation
import CrosstiveRuntime

/// The app's audio session as the module uses it. Every start of a sound or of the microphone
/// activates it: a phone call or another library may have ended it since the last one.
final class Session: @unchecked Sendable {
    private let lock = NSRecursiveLock()
    private var mode = AudioMode(mix: nil, obeysSilentSwitch: nil, usesEarpiece: nil)
    /// What uses the microphone now, with the one it chose.
    private var microphones: [ObjectIdentifier: String?] = [:]
    private var isOn = false
    /// Other apps played when the app took the session, and go on once it is given back.
    private var othersWait = false
    /// Counts what began here: an end that was decided before is void.
    private var starts = 0
    private var rest: Task<Void, Never>?
    /// Set while another module of the app keeps the session from its end here.
    private var waiting: (@Sendable () -> Bool)?
    private var interruptions: AudioInterruptions?

    private var session: AVAudioSession { AVAudioSession.sharedInstance() }

    func setMode(_ mode: AudioMode) {
        lock.withLock {
            self.mode = mode
            // A sound that plays gets the mode at once.
            if isOn { try? configure() }
        }
    }

    func activate() throws(AudioError) {
        lock.lock()
        defer { lock.unlock() }
        rest?.cancel()
        waiting = nil
        starts += 1
        do {
            try configure()
            if mode.mix != .mix, session.isOtherAudioPlaying { othersWait = true }
            try session.setActive(true)
            isOn = true
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    /// Gives other apps their sound back a moment after the app's last one, so that one sound
    /// may follow another. `isSilent` is asked again then.
    func release(ifStill isSilent: @escaping @Sendable () -> Bool) {
        lock.withLock {
            guard isOn, microphones.isEmpty else { return }
            rest?.cancel()
            rest = Task { [weak self] in
                try? await Task.sleep(nanoseconds: 700_000_000)
                guard let self else { return }
                let start = lock.withLock { self.starts }
                if !Task.isCancelled { end(ifStill: isSilent, since: start) }
            }
        }
    }

    private func end(ifStill isSilent: @escaping @Sendable () -> Bool, since start: Int) {
        // It takes the module's lock, which comes before this one.
        guard isSilent() else { return }
        lock.withLock {
            guard start == starts, isOn, microphones.isEmpty else { return }
            // Set before the question, or an end in between would find nothing that waits.
            waiting = isSilent
            // Deactivating stops every sound of the app, also a video's.
            guard !AudioUse.sound.isOn, !AudioUse.microphone.isOn else { return }
            waiting = nil
            isOn = false
            guard !isInCall else { return }
            if othersWait {
                othersWait = false
                try? session.setActive(false, options: .notifyOthersOnDeactivation)
            } else {
                // Without a microphone, a wireless headset sounds good again.
                try? configure()
            }
        }
    }

    /// Whether a call set the session up, also one that another library of the app carries.
    private var isInCall: Bool { [.voiceChat, .videoChat, .gameChat].contains(session.mode) }

    private func configure() throws {
        // Without the category of whoever listens, such as SpeechRecognition, the microphone is gone.
        if microphones.isEmpty, AudioUse.microphone.isOn { return }
        let mix: AVAudioSession.CategoryOptions =
            switch mode.mix ?? .solo {
            case .solo: []
            case .mix: .mixWithOthers
            case .duck: .duckOthers
            }
        #if os(iOS)
            let usesEarpiece = mode.usesEarpiece ?? false
            if !microphones.isEmpty || usesEarpiece {
                var options: AVAudioSession.CategoryOptions = [.allowBluetoothA2DP]
                if !usesEarpiece { options.insert(.defaultToSpeaker) }
                // Only a call-quality connection carries the microphone of a wireless headset.
                let chosen = microphones.values.compactMap { $0 }.last
                if chosen != nil { options.insert(.allowBluetoothHFP) }
                try set(.playAndRecord, options.union(mix))
                let port = session.availableInputs?.first { $0.uid == chosen }
                // `nil` lets the system choose again.
                if !microphones.isEmpty, session.preferredInput?.uid != port?.uid {
                    try session.setPreferredInput(port)
                }
                return
            }
        #endif
        if mode.obeysSilentSwitch ?? false {
            // The system lets no sound that the switch silences duck others.
            try set(mix.isEmpty ? .soloAmbient : .ambient, [])
        } else {
            try set(.playback, mix)
        }
    }

    /// Gives a sound that plays on the session it asked for, once nobody uses the microphone.
    private func settle() {
        endIfWaiting()
        lock.withLock {
            // Not while a call of another library goes on.
            if isOn, !isInCall { try? configure() }
        }
    }

    private func endIfWaiting() {
        let (start, waiting) = lock.withLock { (starts, waiting) }
        if let waiting { end(ifStill: waiting, since: start) }
    }

    private func set(
        _ category: AVAudioSession.Category, _ options: AVAudioSession.CategoryOptions
    ) throws {
        guard session.category != category || session.categoryOptions != options else { return }
        // A call keeps its mode, but nothing else that used the session leaves one.
        let mode = category == .playAndRecord && isInCall ? session.mode : .default
        try session.setCategory(category, mode: mode, options: options)
    }

    #if os(iOS)
        /// Opens the session for `user`, which reads the microphone until `closeMicrophone`.
        /// `AudioModule` then releases the session, unless a sound plays.
        func openMicrophone(_ id: String?, for user: AnyObject) throws(AudioError) {
            lock.lock()
            defer { lock.unlock() }
            microphones[ObjectIdentifier(user)] = .some(id)
            AudioUse.microphone.begin(user)
            do {
                try activate()
            } catch {
                closeMicrophone(for: user)
                throw error
            }
        }

        func closeMicrophone(for user: AnyObject) {
            lock.withLock { _ = microphones.removeValue(forKey: ObjectIdentifier(user)) }
            AudioUse.microphone.end(user)
        }

        /// The microphones, which the system lists only for an app that may record.
        func available() throws(AudioError) -> [Microphone] {
            lock.lock()
            defer { lock.unlock() }
            // What listens now set a category that lists them, and nothing else may change it.
            if AudioUse.microphone.isOn { return microphonesNow() }
            let before = (session.category, session.mode, session.categoryOptions)
            let options: AVAudioSession.CategoryOptions = [
                .allowBluetoothA2DP, .allowBluetoothHFP, .defaultToSpeaker, .mixWithOthers,
            ]
            do {
                try session.setCategory(.playAndRecord, options: options)
                defer { try? session.setCategory(before.0, mode: before.1, options: before.2) }
                return microphonesNow()
            } catch {
                throw .failed(message: error.localizedDescription)
            }
        }

        private func microphonesNow() -> [Microphone] {
            (session.availableInputs ?? []).map { Microphone(id: $0.uid, name: $0.portName) }
        }

        /// Records in stereo where the microphone can, and returns whether it does.
        func useStereo() -> Bool {
            guard let input = session.currentRoute.inputs.first,
                let source = input.dataSources?.first(where: {
                    $0.supportedPolarPatterns?.contains(.stereo) ?? false
                })
            else { return session.inputNumberOfChannels > 1 }
            do {
                try source.setPreferredPolarPattern(.stereo)
                try input.setPreferredDataSource(source)
                try session.setPreferredInputOrientation(.portrait)
            } catch {
                return false
            }
            return session.inputNumberOfChannels > 1
        }
    #endif

    /// Calls `changed` when the system ends the session, as for a phone call, and afterwards.
    func watch(_ changed: @escaping @Sendable (AudioInterruptions.Change) -> Void) {
        // Setting up or ending the session can block, and whoever is done may hold a lock.
        AudioUse.microphone.whenEnded { [weak self] in Task { self?.settle() } }
        AudioUse.sound.whenEnded { [weak self] in Task { self?.endIfWaiting() } }
        interruptions = AudioInterruptions(changed)
    }
}
