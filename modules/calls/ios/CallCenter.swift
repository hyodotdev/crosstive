import AVFAudio
import CallKit
import CrosstiveRuntime

/// A call as CallKit takes it.
struct SystemCall: @unchecked Sendable {
    let id: UUID
    /// The `id` as the app wrote it, which its events give back.
    let text: String
    let name: String
    let handle: CXHandle
    let video: Bool

    init(_ call: Call) throws(CallsError) {
        guard let id = UUID(uuidString: call.id) else {
            throw .invalidInput(message: "`id` is no UUID.")
        }
        if call.name.isEmpty { throw .invalidInput(message: "`name` is empty.") }
        if call.handle.isEmpty { throw .invalidInput(message: "`handle` is empty.") }
        self.id = id
        text = call.id
        name = call.name
        video = call.video == true
        let digits = CharacterSet(charactersIn: "+0123456789 ()-.")
        let kind: CXHandle.HandleType =
            if call.handle.contains("@") {
                .emailAddress
            } else if call.handle.unicodeScalars.allSatisfy(digits.contains) {
                .phoneNumber
            } else {
                .generic
            }
        handle = CXHandle(type: kind, value: call.handle)
    }

    var update: CXCallUpdate {
        let update = CXCallUpdate()
        update.remoteHandle = handle
        update.localizedCallerName = name
        update.hasVideo = video
        update.supportsHolding = true
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsDTMF = false
        return update
    }
}

/// The calls of the app, and what CallKit tells about them.
final class CallCenter: NSObject, @unchecked Sendable {
    // The app may start for a call, before JavaScript listens.
    let answered = Broadcast<CallId>(waits: true)
    let ended = Broadcast<CallId>(waits: true)
    let muteChanged = Broadcast<MuteChange>(waits: true)
    let holdChanged = Broadcast<HoldChange>(waits: true)
    let audioChanged = Broadcast<AudioChange>(waits: true)

    private struct Entry {
        let id: UUID
        /// The id as the app wrote it.
        let text: String
        var state: CallState
        var muted = false
        let since = Date()
    }

    private let provider: CXProvider
    private let controller = CXCallController()
    private let lock = NSLock()
    /// In the order they came.
    private var calls: [Entry] = []
    /// What the app asked for itself, which it gets no event for. Each ends once CallKit did it.
    private var own: [UUID: AsyncThrowingStream<Void, any Error>.Continuation] = [:]

    /// Whether the session has the mode of a call.
    private var hasMode = false
    /// Whether CallKit runs the session.
    private var sounds = false

    override init() {
        let configuration = CXProviderConfiguration()
        configuration.supportsVideo = true
        configuration.maximumCallGroups = 2
        configuration.maximumCallsPerCallGroup = 1
        configuration.supportedHandleTypes = [.generic, .phoneNumber, .emailAddress]
        provider = CXProvider(configuration: configuration)
        super.init()
        provider.setDelegate(self, queue: DispatchQueue(label: "crosstive.calls"))
    }

    var active: [ActiveCall] {
        lock.withLock {
            calls.map { ActiveCall(id: $0.text, state: $0.state, muted: $0.muted) }
        }
    }

    func ring(_ call: SystemCall) async throws(CallsError) {
        let result = await withCheckedContinuation { answer in
            ring(call) { answer.resume(returning: $0) }
        }
        try result.get()
    }

    /// Tells CallKit before it returns, which iOS wants of a push.
    func ring(
        _ call: SystemCall, done: @escaping @Sendable (Result<Void, CallsError>) -> Void
    ) {
        let isNew = add(call, .ringing)
        provider.reportNewIncomingCall(with: call.id, update: call.update) { [self] error in
            // A push and the app may both tell of a call. It rings already.
            let isKnown =
                (error as? CXErrorCodeIncomingCallError)?.code == .callUUIDAlreadyExists
            guard let error, !isKnown else {
                if isNew { stopRinging(call.id) }
                return done(.success(()))
            }
            if isNew { forget(call.id) }
            done(.failure(CallsError(error)))
        }
    }

    /// Ends a call that nobody answers for a minute.
    private func stopRinging(_ id: UUID) {
        // The id may end and ring again within the minute, which is another call.
        let since = lock.withLock { calls.first { $0.id == id }?.since }
        Task {
            try? await Task.sleep(nanoseconds: 60 * NSEC_PER_SEC)
            let missed = lock.withLock { () -> String? in
                guard
                    let index = calls.firstIndex(where: {
                        $0.id == id && $0.since == since && $0.state == .ringing
                    })
                else { return nil }
                return calls.remove(at: index).text
            }
            guard let missed else { return }
            resetMode()
            provider.reportCall(with: id, endedAt: nil, reason: .unanswered)
            ended.send(CallId(id: missed))
        }
    }

    /// Rings for a moment for a push that names no call, which iOS wants for every push.
    func ringUnknown(done: @escaping @Sendable () -> Void) {
        let id = UUID()
        provider.reportNewIncomingCall(with: id, update: CXCallUpdate()) { [self] _ in
            provider.reportCall(with: id, endedAt: nil, reason: .failed)
            done()
        }
    }

    func dial(_ call: SystemCall) async throws(CallsError) {
        let isNew = add(call, .dialing)
        let start = CXStartCallAction(call: call.id, handle: call.handle)
        start.isVideo = call.video
        start.contactIdentifier = call.name
        do {
            try await request(start)
        } catch {
            if isNew { forget(call.id) }
            throw error
        }
        provider.reportCall(with: call.id, updated: call.update)
    }

    func connected(_ id: String) throws(CallsError) {
        let id = try find(id)
        change(id) { $0.state = .connected }
        provider.reportOutgoingCall(with: id, connectedAt: nil)
    }

    func answer(_ id: String) async throws(CallsError) {
        try await request(CXAnswerCallAction(call: try find(id)))
    }

    func end(_ id: String, _ reason: EndReason) async throws(CallsError) {
        let call: UUID
        do {
            call = try find(id)
            if reason == .hungUp { return try await request(CXEndCallAction(call: call)) }
        } catch {
            // Also one that ended while CallKit was asked.
            if case .notFound = error { return }
            throw error
        }
        let ended: CXCallEndedReason
        switch reason {
        case .hungUp, .remoteHungUp: ended = .remoteEnded
        case .unanswered: ended = .unanswered
        case .elsewhereHandled: ended = .answeredElsewhere
        case .failed: ended = .failed
        }
        provider.reportCall(with: call, endedAt: nil, reason: ended)
        forget(call)
    }

    func mute(_ id: String, _ muted: Bool) async throws(CallsError) {
        try await request(CXSetMutedCallAction(call: try find(id), muted: muted))
    }

    func hold(_ id: String, _ onHold: Bool) async throws(CallsError) {
        try await request(CXSetHeldCallAction(call: try find(id), onHold: onHold))
    }

    /// CallKit accepts an action before it does it, so this waits for both.
    private func request(_ action: CXCallAction) async throws(CallsError) {
        let (done, end) = AsyncThrowingStream<Void, any Error>.makeStream()
        lock.withLock { own[action.uuid] = end }
        do {
            try await controller.request(CXTransaction(action: action))
        } catch {
            lock.withLock { _ = own.removeValue(forKey: action.uuid) }
            throw CallsError(error)
        }
        do { for try await _ in done {} } catch { throw CallsError(error) }
    }

    /// Returns whether the call is new.
    private func add(_ call: SystemCall, _ state: CallState) -> Bool {
        lock.withLock {
            guard !calls.contains(where: { $0.id == call.id }) else { return false }
            calls.append(Entry(id: call.id, text: call.text, state: state))
            return true
        }
    }

    private func find(_ id: String) throws(CallsError) -> UUID {
        guard let id = UUID(uuidString: id) else {
            throw .invalidInput(message: "`id` is no UUID.")
        }
        guard lock.withLock({ calls.contains { $0.id == id } }) else { throw .notFound }
        return id
    }

    /// Returns whether the call is there. CallKit may still tell of one that is over.
    @discardableResult
    private func change(_ id: UUID, _ change: (inout Entry) -> Void) -> Bool {
        lock.withLock {
            guard let index = calls.firstIndex(where: { $0.id == id }) else { return false }
            change(&calls[index])
            return true
        }
    }

    /// Returns whether the call was there.
    @discardableResult
    private func forget(_ id: UUID) -> Bool {
        let wasThere = lock.withLock {
            let count = calls.count
            calls.removeAll { $0.id == id }
            return calls.count < count
        }
        resetMode()
        return wasThere
    }

    /// Tells CallKit that the action is done, and says whether the user or the system wanted it.
    private func finish(_ action: CXCallAction) -> Bool {
        action.fulfill()
        guard let end = lock.withLock({ own.removeValue(forKey: action.uuid) }) else { return true }
        end.finish()
        return false
    }

    private func text(_ action: CXCallAction) -> String {
        lock.withLock { calls.first { $0.id == action.callUUID }?.text }
            ?? action.callUUID.uuidString.lowercased()
    }

    /// The kind of sound a call needs. CallKit starts the session itself.
    private func prepareAudio() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(
            .playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP])
        lock.withLock { hasMode = true }
    }

    /// The mode tells other modules that a call goes on, also one on hold. It ends with the last
    /// call and its sound, whichever is later.
    private func resetMode() {
        let isOver = lock.withLock {
            guard hasMode, !sounds, calls.isEmpty else { return false }
            hasMode = false
            return true
        }
        if isOver { try? AVAudioSession.sharedInstance().setMode(.default) }
    }
}

extension CallCenter: CXProviderDelegate {
    func providerDidReset(_: CXProvider) {
        let (gone, asked) = lock.withLock {
            defer {
                calls = []
                own = [:]
            }
            return (calls, own)
        }
        resetMode()
        for end in asked.values { end.finish() }
        for call in gone { ended.send(CallId(id: call.text)) }
    }

    func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        prepareAudio()
        _ = finish(action)
        provider.reportOutgoingCall(with: action.callUUID, startedConnectingAt: nil)
    }

    func provider(_: CXProvider, perform action: CXAnswerCallAction) {
        let isThere = change(action.callUUID) { $0.state = .connected }
        if isThere { prepareAudio() }
        if finish(action), isThere { answered.send(CallId(id: text(action))) }
    }

    func provider(_: CXProvider, perform action: CXEndCallAction) {
        let id = text(action)
        let wasThere = forget(action.callUUID)
        if finish(action), wasThere { ended.send(CallId(id: id)) }
    }

    func provider(_: CXProvider, perform action: CXSetMutedCallAction) {
        let isThere = change(action.callUUID) { $0.muted = action.isMuted }
        if finish(action), isThere {
            muteChanged.send(MuteChange(id: text(action), muted: action.isMuted))
        }
    }

    func provider(_: CXProvider, perform action: CXSetHeldCallAction) {
        let isThere = change(action.callUUID) {
            $0.state = action.isOnHold ? .onHold : .connected
        }
        // A sound may have set the session up for itself meanwhile.
        if isThere, !action.isOnHold { prepareAudio() }
        if finish(action), isThere {
            holdChanged.send(HoldChange(id: text(action), onHold: action.isOnHold))
        }
    }

    func provider(_: CXProvider, timedOutPerforming action: CXAction) {
        lock.withLock { own.removeValue(forKey: action.uuid) }?
            .finish(throwing: CallsError.failed(message: "CallKit waited too long."))
    }

    func provider(_: CXProvider, didActivate _: AVAudioSession) {
        lock.withLock { sounds = true }
        AudioUse.microphone.begin(self)
        audioChanged.send(AudioChange(active: true))
    }

    func provider(_: CXProvider, didDeactivate _: AVAudioSession) {
        lock.withLock { sounds = false }
        resetMode()
        AudioUse.microphone.end(self)
        audioChanged.send(AudioChange(active: false))
    }
}

extension CallsError {
    /// What an error of CallKit means.
    init(_ error: any Error) {
        switch error {
        case let error as CallsError: self = error
        case let error as CXErrorCodeIncomingCallError:
            switch error.code {
            case .filteredByBlockList, .filteredByDoNotDisturb: self = .filtered
            case .unentitled: self = .notConfigured
            default: self = .failed(message: error.localizedDescription)
            }
        case let error as CXErrorCodeRequestTransactionError:
            switch error.code {
            case .unknownCallUUID: self = .notFound
            case .unentitled: self = .notConfigured
            default: self = .failed(message: error.localizedDescription)
            }
        default: self = .failed(message: error.localizedDescription)
        }
    }
}
