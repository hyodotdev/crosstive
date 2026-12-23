import Foundation
import WebKit

/// The site of an address or a frame: the scheme, the host, and the port when it is not the usual one.
struct Site: Equatable, CustomStringConvertible {
    let scheme: String
    let host: String
    let port: Int?

    init?(_ url: URL?) {
        guard let url, let scheme = url.scheme?.lowercased(), url.isWeb,
            let host = url.host?.lowercased()
        else { return nil }
        self.init(scheme: scheme, host: host, port: url.port)
    }

    /// `nil` for a page with no site, such as one from `html` without `baseUrl`.
    @MainActor
    init?(_ origin: WKSecurityOrigin) {
        guard ["http", "https"].contains(origin.protocol), !origin.host.isEmpty else { return nil }
        self.init(
            scheme: origin.protocol, host: origin.host.lowercased(),
            port: origin.port == 0 ? nil : origin.port)
    }

    init(scheme: String, host: String, port: Int?) {
        self.scheme = scheme
        self.host = host
        self.port = port == (scheme == "https" ? 443 : 80) ? nil : port
    }

    var description: String { "\(scheme)://\(host)\(port.map { ":\($0)" } ?? "")" }

    /// Whether one of `rules` names this site: `https://example.com`, `https://*.example.com` for
    /// every site below it, or `*`.
    func matches(_ rules: [String]) -> Bool {
        rules.contains { rule in
            if rule == "*" { return true }
            let exact = rule.replacingOccurrences(of: "://*.", with: "://")
            guard let named = Site(URL(string: exact)), named.scheme == scheme, named.port == port
            else { return false }
            return exact == rule ? host == named.host : host.hasSuffix("." + named.host)
        }
    }
}

extension URL {
    var isWeb: Bool { ["http", "https"].contains(scheme?.lowercased()) }
}
