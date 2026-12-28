import CrosstiveRuntime
import KakaoSDKAuth
import KakaoSDKCommon
import KakaoSDKUser
import UIKit

/// The Swift implementation of the KakaoLogin module.
final class KakaoLoginModule: KakaoLoginSpec {
    init() {}

    func signIn(options: KakaoSignInOptions) async throws(KakaoLoginError) -> KakaoToken? {
        try await token { try await $0.signIn(options) }
    }

    func requestScopes(scopes: [String]) async throws(KakaoLoginError) -> KakaoToken? {
        try await token { kakao in
            try kakao.requireUser()
            return try await kakao.screen {
                try await kakao.call {
                    UserApi.shared.loginWithKakaoAccount(scopes: scopes, completion: $0)
                }
            }
        }
    }

    func profile() async throws(KakaoLoginError) -> KakaoProfile {
        try await run { kakao in
            try kakao.requireUser()
            let user: User = try await kakao.call { UserApi.shared.me(completion: $0) }
            guard let id = user.id else {
                throw SdkError(apiFailedMessage: "Kakao returned no user id.")
            }
            let account = user.kakaoAccount
            return KakaoProfile(
                id: String(id),
                nickname: account?.profile?.nickname,
                profileImageUrl: account?.profile?.profileImageUrl?.absoluteString,
                thumbnailImageUrl: account?.profile?.thumbnailImageUrl?.absoluteString,
                email: account?.email,
                emailVerified: account?.isEmailVerified,
                name: account?.name,
                phoneNumber: account?.phoneNumber,
                gender: account?.gender?.rawValue,
                ageRange: account?.ageRange?.rawValue,
                birthyear: account?.birthyear,
                birthday: account?.birthday
            )
        }
    }

    func serviceTerms() async throws(KakaoLoginError) -> [KakaoServiceTerm] {
        try await run { kakao in
            try kakao.requireUser()
            let terms: UserServiceTerms = try await kakao.call {
                UserApi.shared.serviceTerms(result: "app_service_terms", completion: $0)
            }
            return (terms.serviceTerms ?? []).map {
                KakaoServiceTerm(
                    tag: $0.tag, required: $0.required, agreed: $0.agreed,
                    agreedAt: $0.agreedAt?.milliseconds
                )
            }
        }
    }

    func shippingAddress() async throws(KakaoLoginError) -> KakaoShippingAddress? {
        try await run { kakao in
            try kakao.requireUser()
            let found: UserShippingAddress = try await kakao.call {
                UserApi.shared.shippingAddress(completion: $0)
            }
            guard let address = found.shippingAddress else { return nil }
            return
                KakaoShippingAddress(
                    id: String(address.id),
                    name: address.name,
                    isDefault: address.isDefault,
                    receiverName: address.receiverName,
                    receiverPhoneNumber: address.receiverPhoneNumber1,
                    baseAddress: address.baseAddress,
                    detailAddress: address.detailAddress,
                    zoneNumber: address.zoneNumber
                )
        }
    }

    func signOut() async throws(KakaoLoginError) {
        try await run { kakao in
            try kakao.configure()
            guard AuthApi.hasToken() else { return }
            // The SDK deletes the tokens even when Kakao's server does not answer.
            try? await kakao.finish { UserApi.shared.logout(completion: $0) }
        }
    }

    func unlink() async throws(KakaoLoginError) {
        try await run { kakao in
            try kakao.requireUser()
            try await kakao.finish { UserApi.shared.unlink(completion: $0) }
        }
    }

    func javaScriptStopped() { Kakao.reloads.add() }
}

/// Runs `work` and turns what the SDK throws into the module's errors.
@MainActor
private func run<T: Sendable>(
    _ work: @MainActor (Kakao) async throws -> T
) async throws(KakaoLoginError) -> T {
    do {
        return try await work(Kakao.shared)
    } catch let error as KakaoLoginError {
        throw error
    } catch {
        throw failure(error)
    }
}

/// Like `run`, and returns nothing when the user closed the screen.
@MainActor
private func token(
    _ work: @MainActor (Kakao) async throws -> OAuthToken
) async throws(KakaoLoginError) -> KakaoToken? {
    do {
        let issued = try await work(Kakao.shared)
        return KakaoToken(
            accessToken: issued.accessToken,
            refreshToken: issued.refreshToken,
            idToken: issued.idToken,
            accessTokenExpiresAt: issued.expiredAt.milliseconds,
            refreshTokenExpiresAt: issued.refreshTokenExpiredAt.milliseconds,
            scopes: issued.scopes ?? []
        )
    } catch let error as KakaoLoginError {
        throw error
    } catch {
        if cancelled(error) { return nil }
        throw failure(error)
    }
}

/// Whether the user closed the screen or refused to agree.
private func cancelled(_ error: any Error) -> Bool {
    switch error as? SdkError {
    case .ClientFailed(.Cancelled, _)?, .AuthFailed(.AccessDenied, _)?: return true
    default: return false
    }
}

private func failure(_ error: any Error) -> KakaoLoginError {
    guard let error = error as? SdkError else {
        return .failed(reason: nil, message: error.localizedDescription)
    }
    if error.isInvalidTokenError() { return .notSignedIn }
    switch error {
    case .ClientFailed(.TokenNotFound, _):
        return .notSignedIn
    case .ClientFailed(let reason, let message):
        return .failed(reason: "\(reason)", message: message ?? "\(reason)")
    case .ApiFailed(let reason, let info):
        return .failed(reason: "\(reason)", message: info?.msg ?? "\(reason)")
    case .AuthFailed(let reason, let info):
        return .failed(reason: "\(reason)", message: info?.errorDescription ?? reason.rawValue)
    case .AppsFailed(let reason, let info):
        return .failed(reason: reason.rawValue, message: info?.errorMsg ?? reason.rawValue)
    }
}

/// Kakao's SDK, set up once, and the one sign-in screen that may be open.
@MainActor
private final class Kakao {
    static let shared = Kakao()
    nonisolated static let reloads = Stops()

    private var configured = false
    private var open = false

    /// KakaoTalk sign-in only: whether the app went to the background, and
    /// whether KakaoTalk opened the app again with an answer.
    private var left = false
    private var answered = false
    /// Ends the KakaoTalk sign-in that is waiting.
    private var abandon: (() -> Void)?

    func configure() throws {
        if configured { return }
        let key = Bundle.main.object(forInfoDictionaryKey: "KAKAO_APP_KEY") as? String ?? ""
        if key.isEmpty { throw KakaoLoginError.notConfigured }
        KakaoSDK.initSDK(appKey: key)
        configured = true
        // React Native posts every URL that opens the app.
        NotificationCenter.default.addObserver(
            forName: Notification.Name("RCTOpenURLNotification"), object: nil, queue: .main
        ) { notification in
            guard let text = notification.userInfo?["url"] as? String, let url = URL(string: text)
            else { return }
            MainActor.assumeIsolated {
                guard AuthApi.isKakaoTalkLoginUrl(url) else { return }
                Kakao.shared.answered = true
                _ = AuthController.handleOpenUrl(url: url)
            }
        }
    }

    func requireUser() throws {
        try configure()
        if !AuthApi.hasToken() { throw KakaoLoginError.notSignedIn }
    }

    func signIn(_ options: KakaoSignInOptions) async throws -> OAuthToken {
        try configure()
        return try await screen {
            let web = options.webOnly == true
            if !web {
                do {
                    return try await self.talk(options)
                } catch let error where cancelled(error) {
                    throw error
                } catch {
                    // KakaoTalk is missing or could not sign in; the web page still can.
                }
            }
            return try await self.call {
                UserApi.shared.loginWithKakaoAccount(
                    prompts: web ? [.Login] : nil,
                    channelPublicIds: nil,
                    serviceTerms: options.serviceTerms,
                    nonce: options.nonce,
                    completion: $0
                )
            }
        }
    }

    /// Runs `work` as the only sign-in screen, while the app is on screen.
    func screen<T>(_ work: @MainActor () async throws -> T) async throws -> T {
        let call = CallOrder.current
        guard await AppScreen.ready() != nil, !open, !Self.reloads.came(after: call) else {
            throw KakaoLoginError.busy
        }
        open = true
        defer { open = false }
        return try await work()
    }

    private func talk(_ options: KakaoSignInOptions) async throws -> OAuthToken {
        left = false
        answered = false
        let center = NotificationCenter.default
        let observers = [
            center.addObserver(
                forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main
            ) { _ in MainActor.assumeIsolated { Kakao.shared.left = true } },
            center.addObserver(
                forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main
            ) { _ in MainActor.assumeIsolated { Kakao.shared.cameBack() } },
        ]
        defer {
            for observer in observers { center.removeObserver(observer) }
            abandon = nil
        }
        return try await call { done in
            self.abandon = { done(nil, SdkError(reason: .Cancelled)) }
            UserApi.shared.loginWithKakaoTalk(
                // Without KakaoTalk any other method opens its download page in Safari.
                launchMethod: .UniversalLinkOnly,
                serviceTerms: options.serviceTerms, nonce: options.nonce, completion: done
            )
        }
    }

    /// The SDK never answers when the user comes back from KakaoTalk by hand.
    private func cameBack() {
        guard left, abandon != nil else { return }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 1_000_000_000)
            guard self.left, !self.answered, let abandon = self.abandon else { return }
            AuthController.shared.authorizeWithTalkCompletionHandler = nil
            abandon()
        }
    }

    /// Waits for an SDK call that answers once with a value or an error.
    func call<T>(_ start: (@escaping (T?, (any Error)?) -> Void) -> Void) async throws -> T {
        try await withCheckedThrowingContinuation { continuation in
            var waiting: CheckedContinuation<T, any Error>? = continuation
            start { value, error in
                guard let continuation = waiting else { return }
                waiting = nil
                if let value {
                    continuation.resume(returning: value)
                } else {
                    continuation.resume(throwing: error ?? SdkError())
                }
            }
        }
    }

    /// Waits for an SDK call that answers with an error or nothing.
    func finish(_ start: (@escaping ((any Error)?) -> Void) -> Void) async throws {
        let _: Bool = try await call { done in
            start { error in done(error == nil ? true : nil, error) }
        }
    }
}

extension Date {
    fileprivate var milliseconds: Double { (timeIntervalSince1970 * 1000).rounded() }
}
