import CrosstiveRuntime
import Foundation

/// Lets the last call for a notification win, whichever has its picture first.
final class LatestCall: @unchecked Sendable {
    private let lock = NSLock()
    private var done: [String: (call: Int, isCancel: Bool)] = [:]
    private let cancelled = Stops()

    /// Does `work` for the notification `id`, unless a later call did. Returns whether it did.
    @discardableResult
    func ifNewest(_ id: String, _ call: Int, isCancel: Bool = false, _ work: () -> Void) -> Bool {
        lock.withLock {
            guard call >= done[id]?.call ?? 0, !cancelled.came(after: call) else { return false }
            work()
            done[id] = (call, isCancel)
            return true
        }
    }

    /// Does `work`, which removes every notification.
    func cancelAll(_ work: () -> Void) {
        lock.withLock {
            cancelled.add()
            work()
        }
    }

    /// Whether the last word on what `call` added was to cancel it.
    func isCancelled(_ id: String, after call: Int) -> Bool {
        lock.withLock {
            guard let last = done[id], last.call > call else { return cancelled.came(after: call) }
            return last.isCancel || cancelled.came(after: last.call)
        }
    }
}
