import Foundation

/// Sends the values of one event to everyone who listens. Each stream gets
/// every value sent after it was made. One that waits keeps the newest values
/// while nobody listens, such as the tap that started the app, for the first
/// stream.
public final class Broadcast<Value: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var listeners: [UUID: Listener] = [:]
    private let waits: Bool
    private var waiting: [Item] = []
    private static var waitingLimit: Int { 64 }

    public init(waits: Bool = false) { self.waits = waits }

    public func send(_ value: Value) {
        for listener in all(orKeep: { .value(value) }) { listener.add(.value(value)) }
    }

    /// Forgets the values that wait for a listener and are over.
    public func forget(where isOver: (Value) -> Bool) {
        lock.withLock {
            waiting.removeAll { item in
                if case .value(let value) = item { isOver(value) } else { false }
            }
        }
    }

    /// Returns once JavaScript has every value sent before. Await it at the
    /// end of a member whose caller must not get an event after the result.
    /// One that waits returns after the first stream took what it kept.
    public func delivered() async {
        for listener in all() {
            await withCheckedContinuation { listener.add(.mark($0)) }
        }
        guard waits else { return }
        await withCheckedContinuation { mark in
            let isKept = lock.withLock {
                guard !waiting.isEmpty else { return false }
                waiting.append(.mark(mark))
                return true
            }
            if !isKept { mark.resume() }
        }
    }

    /// A stream that listens by the time this returns.
    public func stream() -> AsyncStream<Value> {
        let id = UUID()
        let listener = Listener()
        lock.withLock {
            for item in waiting { listener.add(item) }
            waiting = []
            listeners[id] = listener
        }
        // Pulled, so asking for a value tells that the one before was handled.
        return AsyncStream {
            await listener.next()
        } onCancel: { [weak self] in
            self?.lock.withLock { _ = self?.listeners.removeValue(forKey: id) }
            listener.end()
        }
    }

    private func all(orKeep item: () -> Item? = { nil }) -> [Listener] {
        lock.withLock {
            if waits, listeners.isEmpty, let item = item() {
                waiting.append(item)
                if waiting.count > Self.waitingLimit, case .mark(let mark) = waiting.removeFirst() {
                    mark.resume()
                }
            }
            return Array(listeners.values)
        }
    }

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
