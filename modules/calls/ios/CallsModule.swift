import CrosstiveRuntime
import Foundation

/// The Swift implementation of the Calls module. The app creates it at launch: a push that rings
/// can start the app.
final class CallsModule: CallsSpec {
    private let center: CallCenter
    private let push: CallPush?

    init() {
        let center = CallCenter()
        self.center = center
        push = CallPush.isDeclared ? CallPush(center) : nil
    }

    func showIncoming(call: Call) async throws(CallsError) {
        try await center.ring(try SystemCall(call))
    }

    func startOutgoing(call: Call) async throws(CallsError) {
        try await center.dial(try SystemCall(call))
    }

    func setConnected(id: String) async throws(CallsError) { try center.connected(id) }

    func answer(id: String) async throws(CallsError) { try await center.answer(id) }

    func end(id: String, reason: EndReason?) async throws(CallsError) {
        try await center.end(id, reason ?? .hungUp)
    }

    func setMuted(id: String, muted: Bool) async throws(CallsError) {
        try await center.mute(id, muted)
    }

    func setOnHold(id: String, onHold: Bool) async throws(CallsError) {
        try await center.hold(id, onHold)
    }

    func active() async -> [ActiveCall] { center.active }

    func pushTokenIOS() -> String? { push?.token }

    func pushTokenChangedIOS() -> AsyncStream<PushToken> {
        push?.tokens.stream() ?? AsyncStream { _ in }
    }

    func answered() -> AsyncStream<CallId> { center.answered.stream() }
    func ended() -> AsyncStream<CallId> { center.ended.stream() }
    func muteChanged() -> AsyncStream<MuteChange> { center.muteChanged.stream() }
    func holdChanged() -> AsyncStream<HoldChange> { center.holdChanged.stream() }

    func audioChanged() -> AsyncStream<AudioChange> { center.audioChanged.stream() }
}
