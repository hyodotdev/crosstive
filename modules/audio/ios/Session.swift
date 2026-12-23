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
                self?.lock.withLock {
                    if !Task.isCancelled { self?.end(ifStill: isSilent) }
                }
            }
        }
    }

    private func end(ifStill isSilent: @escaping @Sendable () -> Bool) {
        lock.withLock {
            waiting = nil
            guard isOn, microphones.isEmpty, isSilent() else { return }
            // Deactivating stops every sound of the app, also a video's.
            guard !AudioUse.sound.isOn, !AudioUse.microphone.isOn else {
                waiting = isSilent
                return
            }
            isOn = false
            // A call that another library of the app carries.
            guard ![.voiceChat, .videoChat, .gameChat].contains(session.mode) else { return }
            if othersWait {
                othersWait = false
                try? session.setActive(false, options: .notifyOthersOnDeactivation)
            } else {
                // Without a microphone, a wireless headset sounds good again.
                try? configure()
            }
        }
    }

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

    /// Sets the session up for a sound that began while another module listened. After a recording
    /// of this module, `release` does it.
    private func settle() {
        lock.withLock {
            endIfWaiting()
            if isOn, session.category != .playAndRecord { try? configure() }
        }
    }

    private func endIfWaiting() {
        lock.withLock {
            if let waiting { end(ifStill: waiting) }
        }
    }

    private func set(
        _ category: AVAudioSession.Category, _ options: AVAudioSession.CategoryOptions
    ) throws {
        guard session.category != category || session.categoryOptions != options else { return }
        try session.setCategory(category, options: options)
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
            let before = (session.category, session.mode, session.categoryOptions)
            let options: AVAudioSession.CategoryOptions = [
                .allowBluetoothA2DP, .allowBluetoothHFP, .defaultToSpeaker, .mixWithOthers,
            ]
            do {
                try session.setCategory(.playAndRecord, options: options)
                defer { try? session.setCategory(before.0, mode: before.1, options: before.2) }
                return (session.availableInputs ?? []).map {
                    Microphone(id: $0.uid, name: $0.portName)
                }
            } catch {
                throw .failed(message: error.localizedDescription)
            }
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
        AudioUse.microphone.whenEnded { [weak self] in self?.settle() }
        AudioUse.sound.whenEnded { [weak self] in
            // Ending the session can block.
            Task { self?.endIfWaiting() }
        }
        interruptions = AudioInterruptions(changed)
    }
}
