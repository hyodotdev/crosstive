import Foundation

/// The C boundary of a module implemented in Swift. Generated bridges are a
/// thin layer of `@_cdecl` functions over these helpers.
///
/// The contract is documented in the module's generated C header.
public enum Abi {
    public static let ok: Int32 = 0
    public static let moduleError: Int32 = 1
    public static let internalError: Int32 = 2

    public typealias Out = UnsafeMutablePointer<UnsafeMutablePointer<UInt8>?>
    public typealias OutLen = UnsafeMutablePointer<Int>
    public typealias Done =
        @convention(c) (UnsafeMutableRawPointer?, Int32, UnsafeMutablePointer<UInt8>?, Int) -> Void
    public typealias Emit =
        @convention(c) (UnsafeMutableRawPointer?, UnsafeMutablePointer<UInt8>?, Int) -> Void

    /// Copies `data` into memory the receiver returns through `free`.
    static func allocate(_ data: Data) -> (UnsafeMutablePointer<UInt8>?, Int) {
        guard !data.isEmpty else { return (nil, 0) }
        let buffer = UnsafeMutablePointer<UInt8>.allocate(capacity: data.count)
        data.copyBytes(to: buffer, count: data.count)
        return (buffer, data.count)
    }

    public static func free(_ data: UnsafeMutablePointer<UInt8>?, _ size: Int) {
        data?.deallocate()
    }

    public static func give(_ data: Data, _ out: Out, _ outLen: OutLen) {
        (out.pointee, outLen.pointee) = allocate(data)
    }

    public static func give(_ text: String, _ out: Out, _ outLen: OutLen) {
        give(Data(text.utf8), out, outLen)
    }

    public static func give<T: Wire>(wire value: T, _ out: Out, _ outLen: OutLen) {
        give(value.wireData, out, outLen)
    }

    public static func bytes(_ data: UnsafePointer<UInt8>?, _ size: Int) -> Data {
        guard let data, size > 0 else { return Data() }
        return Data(bytes: data, count: size)
    }

    public static func string(_ data: UnsafePointer<UInt8>?, _ size: Int) -> String {
        String(decoding: UnsafeBufferPointer(start: data, count: size), as: UTF8.self)
    }

    /// Reads a wire-encoded argument. On failure, writes the message and
    /// returns `nil`; the caller returns `internalError`.
    public static func decode<T: Wire>(
        _ data: UnsafePointer<UInt8>?, _ size: Int, _ error: Out, _ errorLen: OutLen
    ) -> T? {
        do {
            return try T(wireData: bytes(data, size))
        } catch let failure {
            give("\(failure)", error, errorLen)
            return nil
        }
    }

    /// The module instance, or `nil` after writing why it could not start.
    public static func module<M>(_ instance: Instance<M>, _ error: Out, _ errorLen: OutLen) -> M? {
        switch instance.result {
        case .success(let module):
            return module
        case .failure(let failure):
            give("\(failure)", error, errorLen)
            return nil
        }
    }

    /// Writes a member's error and returns `moduleError`.
    public static func fail<E: Wire>(_ failure: E, _ error: Out, _ errorLen: OutLen) -> Int32 {
        give(wire: failure, error, errorLen)
        return moduleError
    }
}

/// Does `work` on the main thread and waits for it. A module that starts with the app is created
/// there, but by its first call in an app that keeps its own `AppDelegate`.
public func onMain<T: Sendable>(_ work: @MainActor () -> T) -> T {
    if Thread.isMainThread { return MainActor.assumeIsolated(work) }
    return DispatchQueue.main.sync { MainActor.assumeIsolated(work) }
}

/// A module's one instance, or why it could not start. Members reach it from
/// any thread, so the module guards its own state.
public final class Instance<M>: @unchecked Sendable {
    fileprivate let result: Result<M, Error>

    public init(_ make: () throws -> M) {
        result = Result(catching: make)
    }

    /// The module, unless it could not start.
    public var module: M? {
        try? result.get()
    }
}

/// Starts the async members of one module in the order JavaScript called
/// them, away from the JavaScript thread.
///
/// On iOS and tvOS 26 a member runs up to its first suspension before the
/// next one starts. On 18 to 25 the code of its members that no actor owns
/// runs one piece at a time. Earlier systems cannot order tasks, and start
/// them as they come.
public final class CallOrder: Sendable {
    enum Ordering {
        case immediate, executor, none
    }

    private let queue = DispatchQueue(label: "crosstive.calls")

    @TaskLocal private static var number: Int?

    /// The place of the async call that runs among all calls, for `Stops`.
    public static var current: Int { number ?? CallNumbers.next() }

    public init() {}

    public func start(_ call: @escaping @Sendable () async -> Void) {
        let number = CallNumbers.next()
        let member: @Sendable () async -> Void = {
            await Self.$number.withValue(number) { await call() }
        }
        if #available(iOS 26.0, tvOS 26.0, macOS 26.0, *) {
            start(member, .immediate)
        } else if #available(iOS 18.0, tvOS 18.0, macOS 15.0, *) {
            start(member, .executor)
        } else {
            start(member, .none)
        }
    }

    /// `start` with the way to order chosen, which the tests do.
    func start(_ member: @escaping @Sendable () async -> Void, _ ordering: Ordering) {
        if ordering == .immediate, #available(iOS 26.0, tvOS 26.0, macOS 26.0, *) {
            queue.async { Task.immediate(operation: member) }
        } else if ordering == .executor, #available(iOS 18.0, tvOS 18.0, macOS 15.0, *) {
            Task(executorPreference: QueueExecutor(queue: queue), operation: member)
        } else {
            Task(operation: member)
        }
    }
}

/// Counts the calls of JavaScript, in its order.
private enum CallNumbers {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var last = 0

    static func next() -> Int {
        lock.withLock {
            last += 1
            return last
        }
    }
}

/// When the app last ended something. A member such as `stop` can overtake an async one that still
/// begins, which asks here before it goes on.
public final class Stops: @unchecked Sendable {
    private let lock = NSLock()
    private var last = 0

    public init() {}

    /// Call it first in the member that stops. Returns its place among all calls.
    @discardableResult
    public func add() -> Int {
        let call = CallOrder.current
        lock.withLock { last = max(last, call) }
        return call
    }

    /// Whether one came after `call`, which the member read from `CallOrder.current`.
    public func came(after call: Int) -> Bool { lock.withLock { last > call } }
}

/// Runs a task's jobs on a serial queue, in the order they were queued.
@available(iOS 18.0, tvOS 18.0, macOS 15.0, *)
private final class QueueExecutor: TaskExecutor {
    private let queue: DispatchQueue

    init(queue: DispatchQueue) {
        self.queue = queue
    }

    func enqueue(_ job: consuming ExecutorJob) {
        let job = UnownedJob(job)
        queue.async { job.runSynchronously(on: self.asUnownedTaskExecutor()) }
    }
}

/// Settles one call of an async member. Exactly one method runs, once.
public struct Completion: @unchecked Sendable {
    private let context: UnsafeMutableRawPointer?
    private let done: Abi.Done

    public init(_ context: UnsafeMutableRawPointer?, _ done: Abi.Done) {
        self.context = context
        self.done = done
    }

    private func finish(_ status: Int32, _ payload: Data) {
        let (data, size) = Abi.allocate(payload)
        done(context, status, data, size)
    }

    public func resolve() {
        finish(Abi.ok, Data())
    }

    public func resolve<T: Wire>(_ value: T) {
        finish(Abi.ok, value.wireData)
    }

    public func reject<E: Wire>(_ failure: E) {
        finish(Abi.moduleError, failure.wireData)
    }

    /// The module instance, or `nil` after failing the call.
    public func module<M>(_ instance: Instance<M>) -> M? {
        switch instance.result {
        case .success(let module):
            return module
        case .failure(let failure):
            finish(Abi.internalError, Data("\(failure)".utf8))
            return nil
        }
    }

    /// Reads a wire-encoded argument, or returns `nil` after failing the call.
    public func decode<T: Wire>(_ data: UnsafePointer<UInt8>?, _ size: Int) -> T? {
        do {
            return try T(wireData: Abi.bytes(data, size))
        } catch let failure {
            finish(Abi.internalError, Data("\(failure)".utf8))
            return nil
        }
    }
}

/// The running sources of one event, keyed by the host's context.
public final class EventSources: @unchecked Sendable {
    private struct Sink: @unchecked Sendable {
        let context: UnsafeMutableRawPointer?
        let emit: Abi.Emit

        func send(_ payload: Data) {
            let (data, size) = Abi.allocate(payload)
            emit(context, data, size)
        }
    }

    private let lock = NSLock()
    private var tasks: [UInt: Task<Void, Never>] = [:]

    public init() {}

    /// Forwards every value of `stream` to the host until `unsubscribe`.
    public func subscribe<T: Wire & Sendable>(
        _ context: UnsafeMutableRawPointer?, _ emit: Abi.Emit, _ stream: AsyncStream<T>
    ) {
        let sink = Sink(context: context, emit: emit)
        let task = Task {
            for await value in stream {
                sink.send(value.wireData)
            }
        }
        lock.withLock { tasks[UInt(bitPattern: context)] = task }
    }

    /// Ends the stream started for `context`, which stops its source.
    public func unsubscribe(_ context: UnsafeMutableRawPointer?) {
        lock.withLock { tasks.removeValue(forKey: UInt(bitPattern: context)) }?.cancel()
    }
}
