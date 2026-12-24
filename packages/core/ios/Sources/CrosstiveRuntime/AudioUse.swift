import Foundation

/// What in the app uses its one audio session now. A module says so here, so that no other one ends
/// the session, or takes the microphone out of it, meanwhile.
public enum AudioUse: Sendable {
    case sound
    case microphone

    private static let lock = NSLock()
    nonisolated(unsafe) private static var users: [AudioUse: Set<ObjectIdentifier>] = [:]
    nonisolated(unsafe) private static var waiting: [AudioUse: [@Sendable () -> Void]] = [:]

    /// Whether anything in the app does this now.
    public var isOn: Bool { Self.lock.withLock { Self.users[self]?.isEmpty == false } }

    /// Whether anything but `user` does this now.
    public func isOn(besides user: AnyObject) -> Bool {
        Self.lock.withLock {
            Self.users[self]?.contains { $0 != ObjectIdentifier(user) } ?? false
        }
    }

    /// Call it before setting up the session.
    public func begin(_ user: AnyObject) {
        Self.lock.withLock { _ = Self.users[self, default: []].insert(ObjectIdentifier(user)) }
    }

    /// Call it once the session is no longer needed. More than one call for a `begin` does no harm.
    public func end(_ user: AnyObject) {
        let work = Self.lock.withLock { () -> [@Sendable () -> Void] in
            let isLast = Self.users[self]?.remove(ObjectIdentifier(user)) != nil
            guard isLast, Self.users[self]?.isEmpty == true else { return [] }
            return Self.waiting[self] ?? []
        }
        for each in work { each() }
    }

    /// Calls `work` whenever the last user is done, for what had to leave the session alone
    /// meanwhile.
    public func whenEnded(_ work: @escaping @Sendable () -> Void) {
        Self.lock.withLock { Self.waiting[self, default: []].append(work) }
    }
}
