import Contacts
import Foundation

/// Reports changes of the store while JavaScript listens and the user allows the contacts.
final class ContactChanges: @unchecked Sendable {
    /// One save posts several notifications, so what comes this close together is one change.
    private static let quiet = 0.3

    private let lock = NSLock()
    private var listener: AsyncStream<ContactsChange>.Continuation?
    private var listeners = 0
    private var observer: (any NSObjectProtocol)?
    private var isWaiting = false

    func stream() -> AsyncStream<ContactsChange> {
        AsyncStream(bufferingPolicy: .bufferingNewest(1)) { continuation in
            let number = lock.withLock {
                listener = continuation
                listeners += 1
                return listeners
            }
            continuation.onTermination = { [weak self] _ in self?.stop(number) }
            startIfAllowed()
        }
    }

    /// Runs at every look at the permission, so a listener from before the user's answer starts.
    func startIfAllowed() {
        guard ContactStore.allowsReading else { return }
        lock.withLock {
            guard listener != nil, observer == nil else { return }
            // The system posts the changes only to an app that has a store.
            _ = ContactStore.shared
            observer = NotificationCenter.default.addObserver(
                forName: .CNContactStoreDidChange, object: nil, queue: nil
            ) { [weak self] _ in self?.changed() }
        }
    }

    private func changed() {
        let isFirst = lock.withLock {
            defer { isWaiting = true }
            return !isWaiting
        }
        guard isFirst else { return }
        DispatchQueue.global().asyncAfter(deadline: .now() + Self.quiet) { [self] in
            let current = lock.withLock {
                isWaiting = false
                return listener
            }
            current?.yield(ContactsChange(at: (Date().timeIntervalSince1970 * 1000).rounded()))
        }
    }

    /// Ends the source, unless a newer listener already took over.
    private func stop(_ number: Int) {
        lock.withLock {
            guard number == listeners else { return }
            listener = nil
            if let observer { NotificationCenter.default.removeObserver(observer) }
            observer = nil
        }
    }
}
