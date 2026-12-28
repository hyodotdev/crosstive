import AVFoundation
import UniformTypeIdentifiers

/// Fetches a progressive file with the app's HTTP headers for `AVPlayer`, which
/// has no public option for them: the asset's URL gets a scheme only this
/// loader answers, and each range `AVPlayer` asks for becomes a request.
final class HeaderLoader: NSObject, AVAssetResourceLoaderDelegate, URLSessionDataDelegate,
    @unchecked Sendable
{
    /// Where the resource loader calls in, and where every property is read and written.
    let queue = DispatchQueue(label: "io.github.hyodotdev.crosstive.video.headers")
    private let headers: [String: String]
    private var session: URLSession?
    private var loads: [Int: Load] = [:]

    private struct Load {
        let request: AVAssetResourceLoadingRequest
        let task: URLSessionDataTask
        /// Bytes to drop when the server sent the whole file instead of the range.
        var skip: Int64 = 0
    }

    init(headers: [String: String]) {
        self.headers = headers
        super.init()
        let operations = OperationQueue()
        operations.underlyingQueue = queue
        operations.maxConcurrentOperationCount = 1
        session = URLSession(configuration: .default, delegate: self, delegateQueue: operations)
    }

    /// `url` with the scheme that sends `AVPlayer` here.
    static func assetURL(_ url: URL) -> URL {
        var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
        parts?.scheme = prefix + (url.scheme ?? "https")
        return parts?.url ?? url
    }

    /// Cancels every request. The session holds this loader until then.
    func close() {
        queue.async {
            self.session?.invalidateAndCancel()
            self.session = nil
            self.loads = [:]
        }
    }

    func resourceLoader(
        _ resourceLoader: AVAssetResourceLoader,
        shouldWaitForLoadingOfRequestedResource loadingRequest: AVAssetResourceLoadingRequest
    ) -> Bool {
        guard let session, let url = loadingRequest.request.url,
            let scheme = url.scheme, scheme.hasPrefix(Self.prefix)
        else { return false }
        var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)
        parts?.scheme = String(scheme.dropFirst(Self.prefix.count))
        guard let source = parts?.url else { return false }
        var request = URLRequest(url: source)
        for (name, value) in headers {
            request.setValue(value, forHTTPHeaderField: name)
        }
        if let data = loadingRequest.dataRequest {
            let start = data.requestedOffset
            let end =
                data.requestsAllDataToEndOfResource
                ? "" : String(start + Int64(data.requestedLength) - 1)
            request.setValue("bytes=\(start)-\(end)", forHTTPHeaderField: "Range")
        }
        let task = session.dataTask(with: request)
        loads[task.taskIdentifier] = Load(request: loadingRequest, task: task)
        task.resume()
        return true
    }

    func resourceLoader(
        _ resourceLoader: AVAssetResourceLoader,
        didCancel loadingRequest: AVAssetResourceLoadingRequest
    ) {
        guard let (id, load) = loads.first(where: { $0.value.request === loadingRequest }) else {
            return
        }
        load.task.cancel()
        loads[id] = nil
    }

    /// The app's `Authorization` and `Cookie` stay with the origin of the file.
    func urlSession(
        _ session: URLSession, task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
        completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        var request = request
        let asked = task.originalRequest
        let isHome = request.url?.origin == asked?.url?.origin
        for name in ["Authorization", "Cookie"] {
            guard let value = asked?.value(forHTTPHeaderField: name) else { continue }
            request.setValue(isHome ? value : nil, forHTTPHeaderField: name)
        }
        completionHandler(request)
    }

    func urlSession(
        _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
        completionHandler: @escaping @Sendable (URLSession.ResponseDisposition) -> Void
    ) {
        guard var load = loads[dataTask.taskIdentifier], let http = response as? HTTPURLResponse
        else { return completionHandler(.cancel) }
        guard (200..<300).contains(http.statusCode) else {
            loads[dataTask.taskIdentifier] = nil
            load.request.finishLoading(
                with: URLError(
                    .badServerResponse,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "The server answered \(http.statusCode) for \(http.url?.absoluteString ?? "")"
                    ]))
            return completionHandler(.cancel)
        }
        let partial = http.statusCode == 206
        if !partial, let offset = load.request.dataRequest?.requestedOffset {
            load.skip = offset
            loads[dataTask.taskIdentifier] = load
        }
        if let info = load.request.contentInformationRequest {
            info.contentType = http.mimeType.flatMap { UTType(mimeType: $0)?.identifier }
            info.isByteRangeAccessSupported = partial
            info.contentLength = Self.totalLength(http) ?? http.expectedContentLength
        }
        completionHandler(.allow)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        guard var load = loads[dataTask.taskIdentifier] else { return }
        var bytes = data
        if load.skip > 0 {
            let dropped = min(Int64(bytes.count), load.skip)
            bytes = bytes.dropFirst(Int(dropped))
            load.skip -= dropped
            loads[dataTask.taskIdentifier] = load
        }
        if !bytes.isEmpty {
            load.request.dataRequest?.respond(with: bytes)
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?)
    {
        guard let load = loads.removeValue(forKey: task.taskIdentifier) else { return }
        if let error {
            load.request.finishLoading(with: error)
        } else {
            load.request.finishLoading()
        }
    }

    private static let prefix = "crosstive-video-"

    /// The length after the slash of `Content-Range: bytes 0-1/12345`.
    private static func totalLength(_ response: HTTPURLResponse) -> Int64? {
        guard let range = response.value(forHTTPHeaderField: "Content-Range"),
            let total = range.split(separator: "/").last
        else { return nil }
        return Int64(total)
    }
}

extension URL {
    /// The scheme, host, and port.
    fileprivate var origin: [String?] {
        let scheme = scheme?.lowercased()
        return [scheme, host?.lowercased(), String(port ?? (scheme == "https" ? 443 : 80))]
    }
}
