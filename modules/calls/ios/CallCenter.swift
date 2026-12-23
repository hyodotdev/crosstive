import AVFAudio
import CallKit
import CrosstiveRuntime

/// A call as CallKit takes it.
struct SystemCall {
    let id: UUID
    let name: String
    let handle: CXHandle
    let video: Bool

    init(_ call: Call) throws(CallsError) {
        guard let id = UUID(uuidString: call.id), !call.name.isEmpty, !call.handle.isEmpty else {
            throw .invalidInput
        }
        self.id = id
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

    private let provider: CXProvider
    private let controller = CXCallController()
    private let lock = NSLock()
    /// In the order they came.
    private var calls: [(id: UUID, name: String, state: CallState, muted: Bool)] = []
    /// What the app asked for itself, which it gets no event for. Each ends once CallKit did it.
    private var own: [UUID: AsyncStream<Void>.Continuation] = [:]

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
            calls.map { ActiveCall(id: $0.name, state: $0.state, muted: $0.muted) }
        }
    }

    func ring(_ call: SystemCall) async throws(CallsError) {
        add(call, .ringing)
        do {
            try await provider.reportNewIncomingCall(with: call.id, update: call.update)
        } catch {
            forget(call.id)
            throw CallsError(error)
        }
    }

    /// Rings for a moment for a push that names no call, which iOS wants for every push.
    func ringUnknown() async {
        let id = UUID()
        try? await provider.reportNewIncomingCall(with: id, update: CXCallUpdate())
        provider.reportCall(with: id, endedAt: nil, reason: .failed)
    }

    func dial(_ call: SystemCall) async throws(CallsError) {
        add(call, .dialing)
        let start = CXStartCallAction(call: call.id, handle: call.handle)
        start.isVideo = call.video
        start.contactIdentifier = call.name
        do {
            try await request(start)
        } catch {
            forget(call.id)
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
        guard let id = try? find(id) else { return }
        let ended: CXCallEndedReason
        switch reason {
        case .hungUp: return try await request(CXEndCallAction(call: id))
        case .remoteHungUp: ended = .remoteEnded
        case .unanswered: ended = .unanswered
        case .elsewhereHandled: ended = .answeredElsewhere
        case .failed: ended = .failed
        }
        provider.reportCall(with: id, endedAt: nil, reason: ended)
        forget(id)
    }

    func mute(_ id: String, _ muted: Bool) async throws(CallsError) {
        try await request(CXSetMutedCallAction(call: try find(id), muted: muted))
    }

    func hold(_ id: String, _ onHold: Bool) async throws(CallsError) {
        try await request(CXSetHeldCallAction(call: try find(id), onHold: onHold))
    }

    /// CallKit accepts an action before it does it, so this waits for both.
    private func request(_ action: CXCallAction) async throws(CallsError) {
        let (done, end) = AsyncStream<Void>.makeStream()
        lock.withLock { own[action.uuid] = end }
        do {
            try await controller.request(CXTransaction(action: action))
        } catch {
            lock.withLock { _ = own.removeValue(forKey: action.uuid) }
            throw CallsError(error)
        }
        for await _ in done {}
    }

    private func add(_ call: SystemCall, _ state: CallState) {
        lock.withLock {
            calls.removeAll { $0.id == call.id }
            calls.append((call.id, call.id.uuidString.lowercased(), state, false))
        }
    }

    private func find(_ id: String) throws(CallsError) -> UUID {
        guard let id = UUID(uuidString: id) else { throw .invalidInput }
        guard lock.withLock({ calls.contains { $0.id == id } }) else { throw .noSuchCall }
        return id
    }

    private func change(
        _ id: UUID,
        _ change: (inout (id: UUID, name: String, state: CallState, muted: Bool)) -> Void
    ) {
        lock.withLock {
            guard let index = calls.firstIndex(where: { $0.id == id }) else { return }
            change(&calls[index])
        }
    }

    private func forget(_ id: UUID) { lock.withLock { calls.removeAll { $0.id == id } } }

    /// Tells CallKit that the action is done, and says whether the user or the system wanted it.
    private func finish(_ action: CXCallAction) -> Bool {
        action.fulfill()
        guard let end = lock.withLock({ own.removeValue(forKey: action.uuid) }) else { return true }
        end.finish()
        return false
    }

    private func text(_ action: CXCallAction) -> String { action.callUUID.uuidString.lowercased() }

    /// The kind of sound a call needs. CallKit starts the session itself.
    private func prepareAudio() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(
            .playAndRecord, mode: .voiceChat, options: [.allowBluetoothHFP])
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
        for end in asked.values { end.finish() }
        for call in gone { ended.send(CallId(id: call.name)) }
    }

    func provider(_ provider: CXProvider, perform action: CXStartCallAction) {
        prepareAudio()
        _ = finish(action)
        provider.reportOutgoingCall(with: action.callUUID, startedConnectingAt: nil)
    }

    func provider(_: CXProvider, perform action: CXAnswerCallAction) {
        prepareAudio()
        change(action.callUUID) { $0.state = .connected }
        if finish(action) { answered.send(CallId(id: text(action))) }
    }

    func provider(_: CXProvider, perform action: CXEndCallAction) {
        forget(action.callUUID)
        if finish(action) { ended.send(CallId(id: text(action))) }
    }

    func provider(_: CXProvider, perform action: CXSetMutedCallAction) {
        change(action.callUUID) { $0.muted = action.isMuted }
        if finish(action) {
            muteChanged.send(MuteChange(id: text(action), muted: action.isMuted))
        }
    }

    func provider(_: CXProvider, perform action: CXSetHeldCallAction) {
        change(action.callUUID) { $0.state = action.isOnHold ? .onHold : .connected }
        if finish(action) {
            holdChanged.send(HoldChange(id: text(action), onHold: action.isOnHold))
        }
    }

    func provider(_: CXProvider, timedOutPerforming action: CXAction) {
        lock.withLock { own.removeValue(forKey: action.uuid) }?.finish()
    }

    func provider(_: CXProvider, didActivate _: AVAudioSession) {
        audioChanged.send(AudioChange(active: true))
    }

    func provider(_: CXProvider, didDeactivate _: AVAudioSession) {
        audioChanged.send(AudioChange(active: false))
    }
}

extension CallsError {
    /// What an error of CallKit means.
    init(_ error: any Error) {
        switch error {
        case let error as CXErrorCodeIncomingCallError:
            switch error.code {
            case .filteredByBlockList, .filteredByDoNotDisturb: self = .filtered
            case .unentitled: self = .notAllowed
            default: self = .failed(message: error.localizedDescription)
            }
        case let error as CXErrorCodeRequestTransactionError:
            switch error.code {
            case .unknownCallUUID: self = .noSuchCall
            case .unentitled: self = .notAllowed
            default: self = .failed(message: error.localizedDescription)
            }
        default: self = .failed(message: error.localizedDescription)
        }
    }
}
