import AuthenticationServices
import CrosstiveRuntime

/// The Swift implementation of the Passkeys module.
@MainActor
final class PasskeysModule: PasskeysSpec {
    nonisolated init() {}

    nonisolated func supported() -> Bool { true }

    func create(options: Json) async throws(PasskeysError) -> Json? {
        let user = options["user"]
        let provider = try provider(options["rp"]?["id"], named: "rp.id")
        let request = provider.createCredentialRegistrationRequest(
            challenge: try bytes(options["challenge"], named: "challenge"),
            name: try text(user?["name"], named: "user.name"),
            userID: try bytes(user?["id"], named: "user.id"))
        request.displayName = user?["displayName"]?.stringValue
        let selection = options["authenticatorSelection"]
        if let level = selection?["userVerification"]?.stringValue {
            request.userVerificationPreference = .init(rawValue: level)
        }
        if let kind = options["attestation"]?.stringValue {
            request.attestationPreference = .init(rawValue: kind)
        }
        if #available(iOS 17.4, *) {
            request.excludedCredentials = try descriptors(options["excludeCredentials"])
        }
        guard let answer = try await Sheet.answer(to: request) else { return nil }
        guard
            let credential = answer as? ASAuthorizationPlatformPublicKeyCredentialRegistration,
            let attestation = credential.rawAttestationObject
        else { throw .failed(message: "iOS returned no passkey.") }
        return json(
            credential,
            response: [
                "attestationObject": .string(attestation.base64URL),
                "transports": ["internal", "hybrid"],
            ])
    }

    func get(options: Json) async throws(PasskeysError) -> Json? {
        let provider = try provider(options["rpId"], named: "rpId")
        let request = provider.createCredentialAssertionRequest(
            challenge: try bytes(options["challenge"], named: "challenge"))
        request.allowedCredentials = try descriptors(options["allowCredentials"])
        if let level = options["userVerification"]?.stringValue {
            request.userVerificationPreference = .init(rawValue: level)
        }
        guard let answer = try await Sheet.answer(to: request) else { return nil }
        guard let credential = answer as? ASAuthorizationPlatformPublicKeyCredentialAssertion else {
            throw .failed(message: "iOS returned no passkey.")
        }
        return json(
            credential,
            response: [
                "authenticatorData": .string(credential.rawAuthenticatorData.base64URL),
                "signature": .string(credential.signature.base64URL),
                "userHandle": .string(credential.userID.base64URL),
            ])
    }

    nonisolated func javaScriptStopped() { Sheet.reloads.add() }

    /// The part of the standard's JSON both answers share.
    private func json(_ credential: any ASPublicKeyCredential, response: [String: Json]) -> Json {
        let id = Json.string(credential.credentialID.base64URL)
        let client = Json.string(credential.rawClientDataJSON.base64URL)
        var answer: [String: Json] = [
            "id": id, "rawId": id, "type": "public-key",
            "response": .object(response.merging(["clientDataJSON": client]) { $1 }),
            "clientExtensionResults": [:],
        ]
        // A passkey of a phone nearby is `cross-platform`. Older systems do not tell, and it is optional.
        if #available(iOS 16.6, *) {
            let attachment =
                (credential as? ASAuthorizationPlatformPublicKeyCredentialAssertion)?.attachment
                ?? (credential as? ASAuthorizationPlatformPublicKeyCredentialRegistration)?
                .attachment
            answer["authenticatorAttachment"] =
                attachment == .crossPlatform ? "cross-platform" : "platform"
        }
        return .object(answer)
    }

    private func provider(
        _ website: Json?, named name: String
    ) throws(PasskeysError) -> ASAuthorizationPlatformPublicKeyCredentialProvider {
        .init(relyingPartyIdentifier: try text(website, named: name))
    }

    private func descriptors(
        _ list: Json?
    ) throws(PasskeysError) -> [ASAuthorizationPlatformPublicKeyCredentialDescriptor] {
        var descriptors: [ASAuthorizationPlatformPublicKeyCredentialDescriptor] = []
        for credential in list?.arrayValue ?? [] {
            descriptors.append(
                .init(credentialID: try bytes(credential["id"], named: "the id of a credential")))
        }
        return descriptors
    }

    private func text(_ value: Json?, named name: String) throws(PasskeysError) -> String {
        guard let text = value?.stringValue, !text.isEmpty else {
            throw .invalidOptions(message: "The options have no \(name).")
        }
        return text
    }

    private func bytes(_ value: Json?, named name: String) throws(PasskeysError) -> Data {
        guard let data = Data(base64URL: try text(value, named: name)) else {
            throw .invalidOptions(message: "\(name) is not in base64url.")
        }
        return data
    }
}

/// Waits for the system's passkey sheet.
@MainActor
private final class Sheet: NSObject, ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding
{
    /// The sheet that is open. The controller holds its delegate weakly.
    private static var current: Sheet?
    nonisolated static let reloads = Stops()

    private let window: UIWindow
    private var continuation: CheckedContinuation<any ASAuthorizationCredential, any Error>?

    private init(window: UIWindow) {
        self.window = window
    }

    /// What the user chose, or `nil` when they closed the sheet.
    static func answer(
        to request: ASAuthorizationRequest
    ) async throws(PasskeysError) -> (any ASAuthorizationCredential)? {
        let call = CallOrder.current
        guard let window = await AppScreen.ready()?.view.window, current == nil,
            !reloads.came(after: call)
        else { throw .busy }
        let sheet = Sheet(window: window)
        current = sheet
        defer { current = nil }
        do {
            return try await sheet.show(request)
        } catch let error as ASAuthorizationError {
            if error.code == .canceled { return nil }
            if #available(iOS 18, *), error.code == .matchedExcludedCredential { throw .exists }
            throw .failed(message: error.localizedDescription)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    private func show(
        _ request: ASAuthorizationRequest
    ) async throws -> any ASAuthorizationCredential {
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        return try await withCheckedThrowingContinuation {
            continuation = $0
            controller.performRequests()
        }
    }

    func presentationAnchor(for _: ASAuthorizationController) -> ASPresentationAnchor { window }

    func authorizationController(
        controller _: ASAuthorizationController,
        didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        continuation?.resume(returning: authorization.credential)
        continuation = nil
    }

    func authorizationController(
        controller _: ASAuthorizationController, didCompleteWithError error: any Error
    ) {
        continuation?.resume(throwing: error)
        continuation = nil
    }
}

/// The base64 WebAuthn uses: `-` and `_`, without padding.
extension Data {
    fileprivate init?(base64URL text: String) {
        let base64 = text.replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        self.init(
            base64Encoded: base64 + String(repeating: "=", count: (4 - base64.count % 4) % 4))
    }

    fileprivate var base64URL: String {
        base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}
