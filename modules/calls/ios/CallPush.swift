import CrosstiveRuntime
import PushKit

/// Rings for a push to the call address of the device, also when the app was closed. iOS ends an
/// app that gets such a push and does not ring at once, so this does not wait for JavaScript.
final class CallPush: NSObject, @unchecked Sendable {
    let tokens = Broadcast<PushToken>(waits: true)
    private let registry = PKPushRegistry(queue: DispatchQueue(label: "crosstive.calls.push"))
    private let center: CallCenter

    /// Whether the app has the background mode, without which Apple gives no address.
    static var isDeclared: Bool {
        (Bundle.main.object(forInfoDictionaryKey: "UIBackgroundModes") as? [String])?
            .contains("voip") == true
    }

    init(_ center: CallCenter) {
        self.center = center
        super.init()
        registry.delegate = self
        registry.desiredPushTypes = [.voIP]
    }

    var token: String? { registry.pushToken(for: .voIP).map(Self.text) }

    private static func text(_ token: Data) -> String {
        token.map { String(format: "%02x", $0) }.joined()
    }

    /// The call in `{"call": {"id", "name", "handle", "video"}}`.
    private static func call(_ payload: PKPushPayload) -> SystemCall? {
        guard let call = payload.dictionaryPayload["call"] as? [String: Any],
            let id = call["id"] as? String, let name = call["name"] as? String
        else { return nil }
        return try? SystemCall(
            Call(
                id: id, name: name, handle: call["handle"] as? String ?? name,
                video: call["video"] as? Bool))
    }
}

extension CallPush: PKPushRegistryDelegate {
    func pushRegistry(
        _: PKPushRegistry, didUpdate credentials: PKPushCredentials, for _: PKPushType
    ) {
        tokens.send(PushToken(token: Self.text(credentials.token)))
    }

    func pushRegistry(
        _: PKPushRegistry, didReceiveIncomingPushWith payload: PKPushPayload, for _: PKPushType,
        completion: @escaping () -> Void
    ) {
        nonisolated(unsafe) let completion = completion
        if let call = Self.call(payload) {
            // The user may have blocked the caller, which is as good as ringing.
            center.ring(call) { _ in completion() }
        } else {
            NSLog("Crosstive got a call push without `call.id` and `call.name`.")
            center.ringUnknown { completion() }
        }
    }
}
