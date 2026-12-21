import AuthenticationServices

/// The Swift implementation of the AppleAuthentication module.
final class AppleAuthenticationModule: AppleAuthenticationSpec {
    init() {}

    func signIn() async throws(AppleAuthenticationError) -> AppleCredential? {
        let credential: ASAuthorizationAppleIDCredential
        do {
            guard let window = await SignIn.window() else { throw AppleAuthenticationError.busy }
            credential = try await SignIn(window: window).credential()
        } catch ASAuthorizationError.canceled {
            return nil
        } catch let error as AppleAuthenticationError {
            throw error
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        func text(_ data: Data?) -> String? { data.flatMap { String(data: $0, encoding: .utf8) } }
        return AppleCredential(
            user: credential.user,
            identityToken: text(credential.identityToken),
            authorizationCode: text(credential.authorizationCode),
            email: credential.email,
            givenName: credential.fullName?.givenName,
            familyName: credential.fullName?.familyName
        )
    }
}

/// Waits for Apple's sign-in sheet.
@MainActor
private final class SignIn: NSObject, ASAuthorizationControllerDelegate,
    ASAuthorizationControllerPresentationContextProviding
{
    /// The sheet that is open. The controller holds its delegate weakly.
    private static var current: SignIn?

    /// The window the sheet opens over. `signIn` fails with `busy` before this when there is none.
    private let window: UIWindow
    private var continuation: CheckedContinuation<ASAuthorizationAppleIDCredential, any Error>?

    static func window() -> UIWindow? {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }?.keyWindow
    }

    init(window: UIWindow) {
        self.window = window
    }

    func credential() async throws -> ASAuthorizationAppleIDCredential {
        guard Self.current == nil else { throw AppleAuthenticationError.busy }
        Self.current = self
        defer { Self.current = nil }
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        return try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            controller.performRequests()
        }
    }

    func presentationAnchor(for _: ASAuthorizationController) -> ASPresentationAnchor {
        window
    }

    func authorizationController(
        controller _: ASAuthorizationController,
        didCompleteWithAuthorization authorization: ASAuthorization
    ) {
        if let credential = authorization.credential as? ASAuthorizationAppleIDCredential {
            continuation?.resume(returning: credential)
        } else {
            continuation?.resume(throwing: ASAuthorizationError(.invalidResponse))
        }
        continuation = nil
    }

    func authorizationController(
        controller _: ASAuthorizationController, didCompleteWithError error: any Error
    ) {
        continuation?.resume(throwing: error)
        continuation = nil
    }
}
