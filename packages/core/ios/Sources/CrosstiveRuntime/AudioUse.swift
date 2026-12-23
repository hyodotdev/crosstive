import Foundation

/// What in the app uses its one audio session now. A module says so here, so that no other one ends
/// the session, or takes the microphone out of it, meanwhile.
public enum AudioUse: Sendable {
    case sound
    case microphone

    private static let lock = NSLock()
    nonisolated(unsafe) private static var users: [AudioUse: Set<ObjectIdentifier>] = [:]
    nonisolated(unsafe) private static var waiting: [@Sendable () -> Void] = []

    /// Whether anything in the app does this now.
    public var isOn: Bool { Self.lock.withLock { Self.users[self]?.isEmpty == false } }

    /// Call it before setting up the session.
    public func begin(_ user: AnyObject) {
        Self.lock.withLock { _ = Self.users[self, default: []].insert(ObjectIdentifier(user)) }
    }

    /// Call it once the session is no longer needed. More than one call for a `begin` does no harm.
    public func end(_ user: AnyObject) {
        let work = Self.lock.withLock { () -> [@Sendable () -> Void] in
            let isLast = Self.users[self]?.remove(ObjectIdentifier(user)) != nil
            guard isLast, self == .microphone, Self.users[self]?.isEmpty == true else { return [] }
            return Self.waiting
        }
        for each in work { each() }
    }

    /// Calls `work` whenever the last user of the microphone is done. A sound that began meanwhile
    /// left the session alone, and sets it up then.
    public static func whenMicrophoneEnds(_ work: @escaping @Sendable () -> Void) {
        lock.withLock { waiting.append(work) }
    }
}
