import CrosstiveRuntime
import NidThirdPartyLogin
import UIKit

/// The Swift implementation of the NaverLogin module.
final class NaverLoginModule: NaverLoginSpec {
    init() {}

    func signIn() async throws(NaverLoginError) -> NaverToken? {
        try await Naver.shared.signIn()
    }

    func profile() async throws(NaverLoginError) -> NaverProfile {
        try await Naver.shared.profile()
    }

    func signOut() async throws(NaverLoginError) {
        try await Naver.shared.signOut()
    }

    func unlink() async throws(NaverLoginError) {
        try await Naver.shared.unlink()
    }

    func javaScriptStopped() { Naver.reloads.add() }
}

/// Naver's SDK, which keeps one sign-in and one set of tokens for the app.
@MainActor
private final class Naver {
    static let shared = Naver()
    nonisolated static let reloads = Stops()

    /// Set by a sign-out. Naver's web page keeps its own session, so the next sign-in asks again.
    private static let signedOutKey = "crosstive.naver-login.signed-out"
    private static let scopes: Set<NidScope> = [.profile, .openid]

    private let oauth = NidOAuth.shared
    private var configured = false
    private var attempt: Attempt?

    func signIn() async throws(NaverLoginError) -> NaverToken? {
        let call = CallOrder.current
        try configure()
        guard await AppScreen.ready() != nil, attempt == nil, !Self.reloads.came(after: call) else {
            throw .busy
        }
        let behavior = Self.behavior
        let viaApp = behavior != .inAppBrowser
        oauth.setLoginBehavior(behavior)
        let again = UserDefaults.standard.bool(forKey: Self.signedOutKey)
        let answer = await withCheckedContinuation { continuation in
            let attempt = Attempt(viaApp: viaApp, continuation: continuation)
            self.attempt = attempt
            // The SDK does not say which thread it answers on.
            let finish: @Sendable (Result<LoginResult, NidError>) -> Void = { result in
                let answer = Self.answer(result)
                Task { @MainActor in self.finish(attempt, answer) }
            }
            if again {
                oauth.reauthenticate(scopes: Self.scopes, callback: finish)
            } else {
                oauth.requestLogin(scopes: Self.scopes, callback: finish)
            }
        }
        switch answer {
        case .success(let token):
            if token != nil { UserDefaults.standard.removeObject(forKey: Self.signedOutKey) }
            return token
        case .failure(let error):
            throw error
        }
    }

    func profile() async throws(NaverLoginError) -> NaverProfile {
        let token = try token()
        let answer: Result<[String: String], NaverLoginError> = await withCheckedContinuation {
            continuation in
            oauth.getUserProfile(accessToken: token) { result in
                continuation.resume(returning: result.mapError(Self.failure))
            }
        }
        switch answer {
        case .success(let fields):
            func text(_ key: String) -> String? { fields[key].flatMap { $0.isEmpty ? nil : $0 } }
            guard let id = text("id") else {
                throw .failed(reason: nil, message: "Naver returned a profile without an ID.")
            }
            return NaverProfile(
                id: id,
                name: text("name"),
                nickname: text("nickname"),
                email: text("email"),
                profileImageUrl: text("profile_image"),
                phoneNumber: text("mobile"),
                gender: text("gender"),
                age: text("age"),
                birthyear: text("birthyear"),
                birthday: text("birthday")
            )
        case .failure(let error):
            throw error
        }
    }

    func signOut() throws(NaverLoginError) {
        try configure()
        oauth.logout()
        UserDefaults.standard.set(true, forKey: Self.signedOutKey)
    }

    func unlink() async throws(NaverLoginError) {
        _ = try token()
        let answer: Result<Void, NaverLoginError> = await withCheckedContinuation { continuation in
            oauth.disconnect { result in
                continuation.resume(returning: result.mapError(Self.failure))
            }
        }
        if case .failure(let error) = answer { throw error }
        try signOut()
    }

    /// Gives the SDK the client ID once. The SDK stops the app when it is used without one.
    private func configure() throws(NaverLoginError) {
        if configured { return }
        guard let clientID = Self.text("NidClientID") else { throw .notConfigured }
        oauth.initialize(
            appName: Self.text("CFBundleDisplayName") ?? Self.text("CFBundleName") ?? "",
            clientId: clientID
        )
        let center = NotificationCenter.default
        center.addObserver(
            forName: Notification.Name("RCTOpenURLNotification"), object: nil, queue: .main
        ) { notification in
            let value = notification.userInfo?["url"]
            guard let url = value as? URL ?? (value as? String).flatMap({ URL(string: $0) }) else {
                return
            }
            MainActor.assumeIsolated { self.opened(url) }
        }
        center.addObserver(
            forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
        ) { _ in
            MainActor.assumeIsolated { self.attempt?.leftApp = true }
        }
        center.addObserver(
            forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
        ) { _ in
            MainActor.assumeIsolated { self.cameBack() }
        }
        configured = true
    }

    private func token() throws(NaverLoginError) -> String {
        try configure()
        guard let token = oauth.accessToken, !token.isExpired else { throw .notSignedIn }
        return token.tokenString
    }

    private func opened(_ url: URL) {
        if oauth.handleURL(url) { attempt?.answered = true }
    }

    /// The Naver app answers with a URL. Coming back without one means the user left it.
    private func cameBack() {
        guard let attempt, attempt.viaApp, attempt.leftApp, !attempt.answered else { return }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            if !attempt.answered { self.finish(attempt, .success(nil)) }
        }
    }

    private func finish(_ attempt: Attempt, _ answer: Result<NaverToken?, NaverLoginError>) {
        guard self.attempt === attempt else {
            // JavaScript was already told this sign-in closed, so nobody is signed in.
            if case .success(.some) = answer { oauth.logout() }
            return
        }
        self.attempt = nil
        attempt.continuation.resume(returning: answer)
    }

    /// The Naver app signs in when it is installed and can open this app again; the web page otherwise.
    private static var behavior: LoginBehavior {
        let scheme = "nidlogin.\(Bundle.main.bundleIdentifier ?? "")".lowercased()
        let types =
            Bundle.main.object(forInfoDictionaryKey: "CFBundleURLTypes") as? [[String: Any]] ?? []
        let returnsHere = types.contains { type in
            (type["CFBundleURLSchemes"] as? [String] ?? []).contains { $0.lowercased() == scheme }
        }
        guard returnsHere else { return .inAppBrowser }
        guard #available(iOS 27.0, *) else {
            guard let naver = URL(string: "naversearchthirdlogin://") else { return .inAppBrowser }
            return UIApplication.shared.canOpenURL(naver) ? .app : .inAppBrowser
        }
        // iOS 27 deprecates asking whether an app is installed, so the SDK checks it itself.
        return .appPreferredWithInAppBrowserFallback
    }

    private static func text(_ key: String) -> String? {
        let text = Bundle.main.object(forInfoDictionaryKey: key) as? String
        return text.flatMap { $0.isEmpty ? nil : $0 }
    }

    private nonisolated static func answer(
        _ result: Result<LoginResult, NidError>
    ) -> Result<NaverToken?, NaverLoginError> {
        switch result {
        case .success(let login):
            return .success(
                NaverToken(
                    accessToken: login.accessToken.tokenString,
                    idToken: login.idToken?.rawValue,
                    accessTokenExpiresAt: (login.accessToken.expiresAt.timeIntervalSince1970 * 1000)
                        .rounded()
                ))
        case .failure(.clientError(.canceledByUser)):
            return .success(nil)
        case .failure(let error):
            return .failure(failure(error))
        }
    }

    private nonisolated static func failure(_ error: NidError) -> NaverLoginError {
        switch error {
        case .clientError(.presentationAnchorNotFound):
            return .busy
        case .clientError(.missingClientConfiguration),
            .clientError(.invalidClientConfigurationFormat):
            return .notConfigured
        case .serverError(.authError(let code, let description)):
            return .failed(reason: code, message: description ?? code)
        default:
            return .failed(reason: nil, message: error.description)
        }
    }
}

/// One open sign-in.
@MainActor
private final class Attempt {
    /// The Naver app may open. From iOS 27 only the SDK knows whether it did.
    let viaApp: Bool
    let continuation: CheckedContinuation<Result<NaverToken?, NaverLoginError>, Never>

    /// The app went to the background, as it does when the Naver app opens.
    var leftApp = false

    /// The Naver app sent its answer.
    var answered = false

    init(
        viaApp: Bool, continuation: CheckedContinuation<Result<NaverToken?, NaverLoginError>, Never>
    ) {
        self.viaApp = viaApp
        self.continuation = continuation
    }
}
