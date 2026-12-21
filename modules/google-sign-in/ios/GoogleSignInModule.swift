import AuthenticationServices
import CryptoKit

/// The Swift implementation of the GoogleSignIn module.
final class GoogleSignInModule: GoogleSignInSpec {
    init() {}

    func signIn(options: GoogleSignInOptions) async throws(GoogleSignInError) -> GoogleUser? {
        guard let client = Self.setting("GIDClientID") else { throw .notConfigured }
        let exchange = CodeExchange(client: client, audience: Self.setting("GIDServerClientID"))
        do {
            guard let window = await WebSignIn.window() else { throw GoogleSignInError.busy }
            let returned = try await WebSignIn(window: window).open(
                exchange.authorizationURL(nonce: options.nonce), returningTo: exchange.scheme)
            guard let code = try exchange.code(in: returned) else { return nil }
            return try await exchange.user(for: code)
        } catch ASWebAuthenticationSessionError.canceledLogin {
            return nil
        } catch let error as GoogleSignInError {
            throw error
        } catch is URLError {
            throw .network
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    // Nothing is kept on the device, and every sign-in asks for the chooser.
    func signOut() async throws(GoogleSignInError) {}

    private static func setting(_ key: String) -> String? {
        let text = Bundle.main.object(forInfoDictionaryKey: key) as? String
        return text.flatMap { $0.isEmpty ? nil : $0 }
    }
}

/// One sign-in with Google's OAuth 2.0 endpoints: an authorization code with PKCE.
private struct CodeExchange {
    let client: String
    /// The client ID the ID token is issued for, when it is not `client`.
    let audience: String?
    private let verifier = Data.random(32).base64URL
    private let state = Data.random(16).base64URL

    /// The client ID with its parts reversed, which Google accepts for an iOS client.
    var scheme: String { client.split(separator: ".").reversed().joined(separator: ".") }

    private var redirect: String { "\(scheme):/oauth2redirect" }

    func authorizationURL(nonce: String?) -> URL {
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64URL
        var fields = [
            ("client_id", client),
            ("redirect_uri", redirect),
            ("response_type", "code"),
            ("scope", "openid email profile"),
            ("code_challenge", challenge),
            ("code_challenge_method", "S256"),
            ("state", state),
            // Without it Google returns at once when the browser has one account.
            ("prompt", "select_account"),
        ]
        if let audience { fields.append(("audience", audience)) }
        if let nonce { fields.append(("nonce", nonce)) }
        return URL(string: "https://accounts.google.com/o/oauth2/v2/auth?\(Self.form(fields))")!
    }

    /// The code in the URL Google returned to, or `nil` when the user refused.
    func code(in returned: URL) throws(GoogleSignInError) -> String? {
        let items = URLComponents(url: returned, resolvingAgainstBaseURL: false)?.queryItems ?? []
        func value(_ name: String) -> String? { items.first { $0.name == name }?.value }
        guard value("state") == state else {
            throw .failed(message: "Google returned to the app with a state it was not given.")
        }
        if let error = value("error") {
            if error == "access_denied" { return nil }
            throw .failed(message: error)
        }
        guard let code = value("code") else {
            throw .failed(message: "Google returned to the app without a code.")
        }
        return code
    }

    func user(for code: String) async throws -> GoogleUser {
        var fields = [
            ("client_id", client),
            ("redirect_uri", redirect),
            ("grant_type", "authorization_code"),
            ("code", code),
            ("code_verifier", verifier),
        ]
        if let audience { fields.append(("audience", audience)) }
        var request = URLRequest(url: URL(string: "https://oauth2.googleapis.com/token")!)
        request.httpMethod = "POST"
        request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data(Self.form(fields).utf8)
        let (body, _) = try await URLSession.shared.data(for: request)

        struct Reply: Decodable {
            let idToken: String?
            let error: String?
            let errorDescription: String?
        }
        struct Claims: Decodable {
            let sub: String
            let email: String?
            let name: String?
            let givenName: String?
            let familyName: String?
            let picture: String?
        }
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        let reply = try? decoder.decode(Reply.self, from: body)
        guard let idToken = reply?.idToken else {
            throw GoogleSignInError.failed(
                message: reply?.errorDescription ?? reply?.error ?? "Google returned no ID token.")
        }
        // The server verifies the token; the app only reads who it names.
        let parts = idToken.split(separator: ".")
        guard parts.count == 3, let payload = Data(base64URL: String(parts[1])),
            let claims = try? decoder.decode(Claims.self, from: payload)
        else { throw GoogleSignInError.failed(message: "Google's ID token could not be read.") }
        return GoogleUser(
            id: claims.sub,
            idToken: idToken,
            email: claims.email,
            name: claims.name,
            givenName: claims.givenName,
            familyName: claims.familyName,
            photoUrl: claims.picture
        )
    }

    /// `URLComponents` leaves `+` as it is, which a server reads as a space.
    private static func form(_ fields: [(String, String)]) -> String {
        var allowed = CharacterSet.alphanumerics
        allowed.insert(charactersIn: "-._~")
        func encoded(_ text: String) -> String {
            text.addingPercentEncoding(withAllowedCharacters: allowed) ?? text
        }
        return fields.map { "\(encoded($0.0))=\(encoded($0.1))" }.joined(separator: "&")
    }
}

/// Waits for the system's web sign-in sheet.
@MainActor
private final class WebSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    /// The sheet that is open. The session holds its context provider weakly.
    private static var current: WebSignIn?

    /// The window the sheet opens over. `signIn` fails with `busy` before this when there is none.
    private let window: UIWindow
    private var session: ASWebAuthenticationSession?
    private var continuation: CheckedContinuation<URL, any Error>?

    static func window() -> UIWindow? {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }?.keyWindow
    }

    init(window: UIWindow) {
        self.window = window
    }

    /// Returns the URL the page went to when it left for the app's `scheme`.
    func open(_ url: URL, returningTo scheme: String) async throws -> URL {
        guard Self.current == nil else { throw GoogleSignInError.busy }
        Self.current = self
        defer { Self.current = nil }
        return try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            let session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme) {
                returned, error in
                let result: Result<URL, any Error> =
                    returned.map { .success($0) }
                    ?? .failure(error ?? ASWebAuthenticationSessionError(.canceledLogin))
                Task { @MainActor in self.finish(result) }
            }
            session.presentationContextProvider = self
            self.session = session
            guard session.start() else {
                let error = GoogleSignInError.failed(message: "The sign-in page did not open.")
                return finish(.failure(error))
            }
        }
    }

    func presentationAnchor(for _: ASWebAuthenticationSession) -> ASPresentationAnchor {
        window
    }

    private func finish(_ result: Result<URL, any Error>) {
        continuation?.resume(with: result)
        continuation = nil
        session = nil
    }
}

extension Data {
    fileprivate static func random(_ count: Int) -> Data {
        Data((0..<count).map { _ in UInt8.random(in: .min ... .max) })
    }

    /// Base64 as RFC 7636 and JWTs write it: `-` and `_`, and no padding.
    fileprivate var base64URL: String {
        base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    fileprivate init?(base64URL text: String) {
        let base64 = text.replacingOccurrences(of: "-", with: "+")
            .replacingOccurrences(of: "_", with: "/")
        self.init(
            base64Encoded: base64.padding(
                toLength: (base64.count + 3) / 4 * 4, withPad: "=", startingAt: 0))
    }
}
