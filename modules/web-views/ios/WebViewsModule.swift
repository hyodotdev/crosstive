import CrosstiveRuntime
import UIKit
import WebKit

/// The Swift implementation of the WebViews module.
final class WebViewsModule: WebViewsSpec {
    init() {}

    func openLink(url: String) async throws(WebViewsError) -> Bool {
        guard let link = URL(string: url), link.scheme != nil else {
            throw .invalidInput(message: "`\(url)` has no scheme.")
        }
        return await Self.open(link)
    }

    @MainActor
    private static func open(_ link: URL) async -> Bool {
        // Only for a link another app may have: a file or a script is not one.
        guard !["file", "javascript", "data", "about", "blob"].contains(link.scheme?.lowercased())
        else { return false }
        return await UIApplication.shared.open(link)
    }

    func cookies(url: String) async throws(WebViewsError) -> [WebCookie] {
        let page = try Self.page(url)
        return await Self.all().filter { $0.isSent(to: page) }.map(WebCookie.init)
    }

    func setCookie(url: String, cookie: NewCookie) async throws(WebViewsError) {
        let page = try Self.page(url)
        guard let made = cookie.made(for: page) else {
            throw .invalidInput(message: "`\(url)` cannot have this cookie.")
        }
        await Self.keep(made)
    }

    func clearData(data: [WebData]?) async {
        await Self.clear(data ?? [.cookies, .storage, .cache])
    }

    private static func page(_ url: String) throws(WebViewsError) -> URL {
        guard let page = URL(string: url), Site(page) != nil else {
            throw .invalidInput(message: "`\(url)` is no `https://` or `http://` address.")
        }
        return page
    }

    @MainActor
    private static func all() async -> [HTTPCookie] {
        await WKWebsiteDataStore.default().httpCookieStore.allCookies()
    }

    @MainActor
    private static func keep(_ cookie: HTTPCookie) async {
        await WKWebsiteDataStore.default().httpCookieStore.setCookie(cookie)
    }

    @MainActor
    private static func clear(_ data: [WebData]) async {
        let cookies: Set = [WKWebsiteDataTypeCookies]
        let cache: Set = [WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeFetchCache]
        let storage = WKWebsiteDataStore.allWebsiteDataTypes().subtracting(cookies).subtracting(
            cache.union([WKWebsiteDataTypeMemoryCache]))
        var types: Set<String> = []
        if data.contains(.cookies) { types.formUnion(cookies) }
        if data.contains(.storage) { types.formUnion(storage) }
        if data.contains(.cache) { types.formUnion(cache) }
        await WKWebsiteDataStore.default().removeData(ofTypes: types, modifiedSince: .distantPast)
        if data.contains(.cache) { await clearMemory() }
    }

    /// Every page of the app empties its own memory, also one of an ad. A page that iOS put to
    /// sleep may never answer, so this waits two seconds at most.
    @MainActor
    private static func clearMemory() async {
        let (done, end) = AsyncStream<Void>.makeStream()
        Task {
            await WKWebsiteDataStore.default().removeData(
                ofTypes: [WKWebsiteDataTypeMemoryCache], modifiedSince: .distantPast)
            end.finish()
        }
        Task {
            try? await Task.sleep(nanoseconds: 2 * NSEC_PER_SEC)
            end.finish()
        }
        for await _ in done {}
    }
}

extension HTTPCookie {
    fileprivate func isSent(to url: URL) -> Bool {
        guard let host = url.host?.lowercased() else { return false }
        let own = domain.lowercased()
        let isForHost =
            own.hasPrefix(".") ? host == own.dropFirst() || host.hasSuffix(own) : host == own
        let asked = url.path.isEmpty ? "/" : url.path
        let isForPath = asked == path || asked.hasPrefix(path.hasSuffix("/") ? path : path + "/")
        return isForHost && isForPath && (!isSecure || url.scheme?.lowercased() == "https")
    }
}

extension WebCookie {
    fileprivate init(_ cookie: HTTPCookie) {
        self.init(
            name: cookie.name, value: cookie.value,
            domain: cookie.domain.hasPrefix(".") ? String(cookie.domain.dropFirst()) : nil,
            path: cookie.path,
            expiresAt: cookie.expiresDate.map { $0.timeIntervalSince1970 * 1000 },
            secure: cookie.isSecure, httpOnly: cookie.isHTTPOnly)
    }
}

extension NewCookie {
    /// The cookie as the page at `url` would set it, or `nil` when no page there can.
    fileprivate func made(for url: URL) -> HTTPCookie? {
        guard let host = url.host?.lowercased(), !name.isEmpty, name.allSatisfy(Self.isPlain),
            !name.contains("="), value.allSatisfy(Self.isPlain),
            path.map({ $0.hasPrefix("/") && $0.allSatisfy(Self.isPlain) }) != false
        else { return nil }
        var properties: [HTTPCookiePropertyKey: Any] = [
            .name: name, .value: value, .path: path ?? "/", .domain: host,
        ]
        if let domain = domain?.lowercased() {
            let site = domain.hasPrefix(".") ? String(domain.dropFirst()) : domain
            guard site.contains("."), host == site || host.hasSuffix("." + site) else { return nil }
            properties[.domain] = "." + site
        }
        if let expiresAt { properties[.expires] = Date(timeIntervalSince1970: expiresAt / 1000) }
        if secure == true { properties[.secure] = "TRUE" }
        if httpOnly == true { properties[HTTPCookiePropertyKey("HttpOnly")] = "TRUE" }
        return HTTPCookie(properties: properties)
    }

    private static func isPlain(_ character: Character) -> Bool {
        character.unicodeScalars.allSatisfy { $0.value > 0x20 && $0.value < 0x7F && $0 != ";" }
    }
}
