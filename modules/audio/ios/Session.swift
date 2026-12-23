import AVFoundation
import CrosstiveRuntime

/// The app's audio session as the module uses it. Every start of a sound or of the microphone
/// activates it: a phone call or another library may have ended it since the last one.
final class Session: @unchecked Sendable {
    /// The system took the session away, or lets the app go on.
    enum Change: Sendable {
        case ended
        case mayResume
    }

    private let lock = NSRecursiveLock()
    private var mode = AudioMode(mix: nil, obeysSilentSwitch: nil, usesEarpiece: nil)
    /// What uses the microphone now, with the one it chose.
    private var microphones: [ObjectIdentifier: String?] = [:]
    private var isOn = false
    /// Other apps played when the app took the session, and go on once it is given back.
    private var othersWait = false
    /// The session's mode after the last start here. Others in the app, such as a video, set their own.
    private var ownMode = AVAudioSession.Mode.default
    private var rest: Task<Void, Never>?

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
        do {
            try configure()
            if mode.mix != .mix, session.isOtherAudioPlaying { othersWait = true }
            try session.setActive(true)
            ownMode = session.mode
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
                if isSilent() { self?.end() }
            }
        }
    }

    private func end() {
        lock.withLock {
            guard !Task.isCancelled, isOn, microphones.isEmpty else { return }
            isOn = false
            // Deactivating stops every sound of the app, also a video's.
            guard session.mode == ownMode, !AudioUse.sound.isOn, !AudioUse.microphone.isOn else {
                return
            }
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
            if isOn, session.category != .playAndRecord { try? configure() }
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
    func watch(_ changed: @escaping @Sendable (Change) -> Void) {
        AudioUse.whenMicrophoneEnds { [weak self] in self?.settle() }
        // Xcode 26 does not know the names of iOS 27.
        #if compiler(>=6.4)
            if #available(iOS 27.0, tvOS 27.0, *) {
                watchActivation(changed)
            } else {
                watchInterruptions(changed)
            }
        #else
            watchInterruptions(changed)
        #endif
    }

    #if compiler(>=6.4)
        @available(iOS 27.0, tvOS 27.0, *)
        private func watchActivation(_ changed: @escaping @Sendable (Change) -> Void) {
            let center = NotificationCenter.default
            center.addObserver(
                forName: AVAudioSession.didBecomeInactiveNotification, object: nil, queue: nil
            ) { notification in
                let context =
                    notification.userInfo?[AVAudioSession.deactivationContextKey]
                    as? AVAudioSession.DeactivationContext
                // The app ending its own session is not an interruption.
                if context?.source == .system { changed(.ended) }
            }
            center.addObserver(
                forName: AVAudioSession.resumptionRecommendationNotification, object: nil,
                queue: nil
            ) { notification in
                let context =
                    notification.userInfo?[AVAudioSession.resumptionContextKey]
                    as? AVAudioSession.ResumptionContext
                if context?.recommendation == .shouldResume { changed(.mayResume) }
            }
        }
    #endif

    @available(iOS, deprecated: 27.0, message: "Use watchActivation(_:)")
    @available(tvOS, deprecated: 27.0, message: "Use watchActivation(_:)")
    private func watchInterruptions(_ changed: @escaping @Sendable (Change) -> Void) {
        NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification, object: nil, queue: nil
        ) { notification in
            let type = notification.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            let options = notification.userInfo?[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
            if type == AVAudioSession.InterruptionType.began.rawValue {
                changed(.ended)
            } else if AVAudioSession.InterruptionOptions(rawValue: options).contains(.shouldResume)
            {
                changed(.mayResume)
            }
        }
    }
}
