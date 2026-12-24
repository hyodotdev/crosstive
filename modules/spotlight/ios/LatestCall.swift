import CoreSpotlight
import CrosstiveRuntime

/// Lets the last call for an item win, whichever has its pictures first.
final class LatestCall: @unchecked Sendable {
    private let lock = NSLock()
    /// The last call that did its work, by the `id` of an item and by the removed group.
    private var items: [String: Int] = [:]
    private var groups: [String: Int] = [:]
    private let removedAll = Stops()

    /// Gives `work` the items that no later call set or removed.
    func set(_ new: [CSSearchableItem], _ call: Int, _ work: ([CSSearchableItem]) -> Void) {
        lock.withLock {
            let left = new.filter { isNewest($0, call) }
            for item in left { items[item.uniqueIdentifier] = call }
            work(left)
        }
    }

    /// Gives `work` the ids that no later call set.
    func remove(_ ids: [String], _ call: Int, _ work: ([String]) -> Void) {
        lock.withLock {
            let left = ids.filter { call >= items[$0] ?? 0 }
            for id in left { items[id] = call }
            work(left)
        }
    }

    func removeGroup(_ group: String, _ call: Int, _ work: () -> Void) {
        lock.withLock {
            groups[group] = max(call, groups[group] ?? 0)
            work()
        }
    }

    func removeAll(_ work: () -> Void) {
        lock.withLock {
            removedAll.add()
            work()
        }
    }

    private func isNewest(_ item: CSSearchableItem, _ call: Int) -> Bool {
        guard call >= items[item.uniqueIdentifier] ?? 0, !removedAll.came(after: call) else {
            return false
        }
        guard let group = item.domainIdentifier else { return true }
        // `notes` also removes `notes.work`.
        return !groups.contains { $1 > call && (group == $0 || group.hasPrefix($0 + ".")) }
    }
}
