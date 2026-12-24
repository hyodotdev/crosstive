import Foundation

/// What a transfer does with its request and the answer. Used on the
/// transfer's queue only.
protocol Work: AnyObject, Sendable {
    /// Makes the task. `isCancelled` tells a long preparation to stop.
    func prepare(
        _ session: URLSession, _ request: URLRequest, isCancelled: () -> Bool
    ) throws(TransferError) -> URLSessionTask

    /// Looks at the answer before its body arrives.
    func accept(_ response: HTTPURLResponse) throws(TransferError)

    /// Takes a part of the answer's body. Returns the progress it means.
    func receive(_ data: Data) throws(TransferError) -> Amount?

    /// The progress a part of the request's body means.
    func sent(_ bytes: Int64, of total: Int64) -> Amount?

    /// The answer is complete. Returns the size of the transfer when all of it moved.
    func finish() throws(TransferError) -> Int64?

    /// Removes temporary files. Runs once for each request, however it ended.
    func cleanUp()

    /// Whether the request has to be sent once more, for the whole file.
    var startsAgain: Bool { get }
}

/// Bytes that are done, and in total when that is known.
struct Amount {
    let bytes: Int64
    let total: Int64?
}

/// One transfer, from the preparation of its request to the answer.
final class Exchange: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    typealias Outcome = Result<HTTPURLResponse, TransferError>

    private static let ticksToTimeout = 10
    private static let progressInterval: TimeInterval = 0.1

    /// Runs everything below, so none of it needs a lock.
    private let queue = DispatchQueue(label: "io.github.hyodotdev.crosstive.transfer")
    private let timeoutMs: UInt32
    /// The part of a file it goes on with, which no other transfer may use.
    let kept: Kept?
    private var work: Work?
    private var session: URLSession?
    private var response: HTTPURLResponse?
    private var continuation: CheckedContinuation<Outcome, Never>?
    private var timer: DispatchSourceTimer?
    private var idleTicks = 0
    private var lastProgress: TimeInterval = 0
    private var didReportAll = false

    /// Guards what `cancel` reaches from another thread.
    private let lock = NSLock()
    private var isCancelled = false
    private let report: (Int64, Int64?) -> Void

    init(timeoutMs: UInt32, kept: Kept?, report: @escaping (Int64, Int64?) -> Void) {
        self.timeoutMs = timeoutMs
        self.kept = kept
        self.report = report
    }

    /// Reports no progress after this returns.
    func run(_ work: Work, request: URLRequest) async -> Outcome {
        let outcome = await send(work, request)
        return work.startsAgain ? await send(work, request) : outcome
    }

    private func send(_ work: Work, _ request: URLRequest) async -> Outcome {
        await withCheckedContinuation { continuation in
            queue.async { self.start(work, request, continuation) }
        }
    }

    /// Ends the transfer, unless its file is in its place. It reports no
    /// progress and writes nothing after this returns.
    func cancel() {
        lock.withLock { isCancelled = true }
        queue.sync { end(.failure(.cancelled)) }
    }

    private func start(
        _ work: Work, _ request: URLRequest, _ continuation: CheckedContinuation<Outcome, Never>
    ) {
        self.work = work
        self.continuation = continuation
        response = nil
        idleTicks = 0
        var request = request
        let configuration = URLSessionConfiguration.default
        // A cache would keep a second copy of every file.
        configuration.urlCache = nil
        // `watch` counts the time instead: these go on while iOS pauses the app.
        request.timeoutInterval = .greatestFiniteMagnitude
        configuration.timeoutIntervalForRequest = .greatestFiniteMagnitude
        configuration.timeoutIntervalForResource = .greatestFiniteMagnitude
        let delegates = OperationQueue()
        delegates.underlyingQueue = queue
        let session = URLSession(
            configuration: configuration, delegate: self, delegateQueue: delegates)
        self.session = session
        do throws(TransferError) {
            let task = try work.prepare(session, request) { lock.withLock { isCancelled } }
            if lock.withLock({ isCancelled }) { throw .cancelled }
            watch()
            task.resume()
        } catch {
            end(.failure(error))
        }
    }

    /// Fails the transfer when nothing moves for `timeoutMs`. Ticks are counted,
    /// not time, so the ones missed while iOS pauses the app do not count.
    private func watch() {
        guard timeoutMs > 0 else { return }
        let timer = DispatchSource.makeTimerSource(queue: queue)
        let interval = DispatchTimeInterval.microseconds(
            Int(timeoutMs) * 1000 / Self.ticksToTimeout)
        timer.schedule(deadline: .now() + interval, repeating: interval)
        timer.setEventHandler { [weak self] in
            guard let self else { return }
            idleTicks += 1
            if idleTicks > Self.ticksToTimeout { end(.failure(.timedOut)) }
        }
        timer.resume()
        self.timer = timer
    }

    private func end(_ outcome: Outcome) {
        guard let continuation else { return }
        self.continuation = nil
        timer?.cancel()
        session?.invalidateAndCancel()
        work?.cleanUp()
        continuation.resume(returning: outcome)
    }

    private func progress(_ amount: Amount?) {
        // A redirect may send the whole body again.
        guard let amount, !didReportAll else { return }
        if amount.bytes == amount.total { return reportAll(amount.bytes) }
        let now = ProcessInfo.processInfo.systemUptime
        guard now - lastProgress >= Self.progressInterval else { return }
        lastProgress = now
        send(amount.bytes, amount.total)
    }

    /// Reports once that the whole transfer is done.
    private func reportAll(_ bytes: Int64) {
        guard !didReportAll else { return }
        didReportAll = true
        send(bytes, bytes)
    }

    private func send(_ bytes: Int64, _ total: Int64?) {
        lock.withLock {
            if !isCancelled { report(bytes, total) }
        }
    }

    /// Whether `session` still runs: one that ended may report that late.
    private func isRunning(_ session: URLSession) -> Bool {
        continuation != nil && session === self.session
    }

    func urlSession(
        _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        idleTicks = 0
        guard isRunning(session), let work, let response = response as? HTTPURLResponse else {
            return completionHandler(.cancel)
        }
        do throws(TransferError) {
            try work.accept(response)
            self.response = response
            completionHandler(.allow)
        } catch {
            completionHandler(.cancel)
            end(.failure(error))
        }
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        idleTicks = 0
        guard isRunning(session), let work else { return }
        do throws(TransferError) {
            progress(try work.receive(data))
        } catch {
            end(.failure(error))
        }
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64,
        totalBytesSent: Int64, totalBytesExpectedToSend: Int64
    ) {
        idleTicks = 0
        guard isRunning(session) else { return }
        progress(work?.sent(totalBytesSent, of: totalBytesExpectedToSend))
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?
    ) {
        guard isRunning(session), let work else { return }
        if let error { return end(.failure(Self.failure(error))) }
        guard let response else {
            return end(.failure(.network(message: "The server sent no answer.")))
        }
        do throws(TransferError) {
            if lock.withLock({ isCancelled }) { throw .cancelled }
            if let size = try work.finish() { reportAll(size) }
            end(.success(response))
        } catch {
            end(.failure(error))
        }
    }

    private static func failure(_ error: Error) -> TransferError {
        switch (error as? URLError)?.code {
        case .timedOut: .timedOut
        case .fileDoesNotExist, .cannotOpenFile, .noPermissionsToReadFile: .fileUnreadable
        default: .network(message: error.localizedDescription)
        }
    }
}
