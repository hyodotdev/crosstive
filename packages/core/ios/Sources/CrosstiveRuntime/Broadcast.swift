import Foundation

/// Sends the values of one event to everyone who listens. Each stream gets
/// every value sent after it was made.
public final class Broadcast<Value: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var listeners: [UUID: Listener] = [:]

    public init() {}

    public func send(_ value: Value) {
        for listener in all { listener.add(.value(value)) }
    }

    /// Returns once JavaScript has every value sent before. Await it at the
    /// end of a member whose caller must not get an event after the result.
    public func delivered() async {
        for listener in all {
            await withCheckedContinuation { listener.add(.mark($0)) }
        }
    }

    /// A stream that listens by the time this returns.
    public func stream() -> AsyncStream<Value> {
        let id = UUID()
        let listener = Listener()
        lock.withLock { listeners[id] = listener }
        // Pulled, so asking for a value tells that the one before was handled.
        return AsyncStream {
            await listener.next()
        } onCancel: { [weak self] in
            self?.lock.withLock { _ = self?.listeners.removeValue(forKey: id) }
            listener.end()
        }
    }

    private var all: [Listener] { lock.withLock { Array(listeners.values) } }

    private enum Item {
        case value(Value)
        case mark(CheckedContinuation<Void, Never>)
    }

    private final class Listener: @unchecked Sendable {
        private let lock = NSLock()
        private var items: [Item] = []
        private var waiting: CheckedContinuation<Value?, Never>?
        private var ended = false

        func add(_ item: Item) {
            lock.withLock {
                switch item {
                case .value(let value):
                    guard !ended else { return }
                    guard let waiting else { return items.append(item) }
                    self.waiting = nil
                    waiting.resume(returning: value)
                case .mark(let mark):
                    guard !ended, waiting == nil else { return mark.resume() }
                    items.append(item)
                }
            }
        }

        func next() async -> Value? {
            await withCheckedContinuation { continuation in
                lock.withLock {
                    while !items.isEmpty {
                        switch items.removeFirst() {
                        case .value(let value): return continuation.resume(returning: value)
                        case .mark(let mark): mark.resume()
                        }
                    }
                    guard !ended else { return continuation.resume(returning: nil) }
                    waiting = continuation
                }
            }
        }

        func end() {
            lock.withLock {
                ended = true
                for case .mark(let mark) in items { mark.resume() }
                items = []
                waiting?.resume(returning: nil)
                waiting = nil
            }
        }
    }
}
