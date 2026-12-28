import AuthenticationServices
import CrosstiveRuntime

/// The Swift implementation of the AppleAuthentication module.
final class AppleAuthenticationModule: AppleAuthenticationSpec {
    private let reloads = Stops()

    init() {}

    func signIn(
        options: AppleSignInOptions
    ) async throws(AppleAuthenticationError) -> AppleCredential? {
        let call = CallOrder.current
        let credential: ASAuthorizationAppleIDCredential
        do {
            guard let window = await AppScreen.ready()?.view.window, !reloads.came(after: call)
            else {
                throw AppleAuthenticationError.busy
            }
            credential = try await SignIn(window: window).credential(nonce: options.nonce)
        } catch ASAuthorizationError.canceled {
            return nil
        } catch ASAuthorizationError.unknown {
            // Apple gives this one code for both, with a message that names neither.
            throw .failed(
                message:
                    "Apple gave no reason (error 1000). Either no Apple account is signed in on "
                    + "this device, or the app lacks the `com.apple.developer.applesignin` entitlement."
            )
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

    func credentialState(
        user: String
    ) async throws(AppleAuthenticationError) -> AppleCredentialState {
        // Apple also passes an error with `notFound`, which the `async` form would throw.
        let (state, failure) = await withCheckedContinuation { continuation in
            ASAuthorizationAppleIDProvider().getCredentialState(forUserID: user) {
                continuation.resume(returning: ($0, $1?.localizedDescription))
            }
        }
        if state == .notFound { return .notFound }
        if let failure { throw .failed(message: failure) }
        switch state {
        case .authorized: return .authorized
        case .transferred: return .transferred
        default: return .revoked
        }
    }

    func javaScriptStopped() { reloads.add() }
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

    init(window: UIWindow) {
        self.window = window
    }

    func credential(nonce: String?) async throws -> ASAuthorizationAppleIDCredential {
        guard Self.current == nil else { throw AppleAuthenticationError.busy }
        Self.current = self
        defer { Self.current = nil }
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        request.nonce = nonce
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
