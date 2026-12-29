import Contacts
import CryptoKit
import Foundation

/// The Swift implementation of the Contacts module.
final class ContactsModule: ContactsSpec {
    private let changes = ContactChanges()

    init() {}

    func pick() async throws(ContactsError) -> Contact? {
        try await ContactScreens.pick()
    }

    func requestPermission() async throws(ContactsError) -> ContactsPermission {
        // A refusal arrives as an error too; the status tells what the user answered.
        _ = try? await CNContactStore().requestAccess(for: .contacts)
        return await permission()
    }

    func permission() async -> ContactsPermission {
        let access = ContactStore.access
        changes.startIfAllowed()
        return access
    }

    func showAccessPickerIOS() async throws(ContactsError) -> [String] {
        try requireAccess()
        guard #available(iOS 18, *), ContactStore.access == .limited else { return [] }
        return try await ContactScreens.chooseShared()
    }

    func list(options: ContactQuery) async throws(ContactsError) -> [Contact] {
        try requireAccess()
        return try await ContactStore.run { store throws(ContactsError) in
            try ContactStore.list(options, in: store)
        }
    }

    func find(id: String) async throws(ContactsError) -> Contact? {
        try requireAccess()
        return try await ContactStore.run { store throws(ContactsError) in
            try ContactStore.contact(id, keys: ContactFields.keys, in: store)
                .map(ContactFields.read)
        }
    }

    func image(id: String) async throws(ContactsError) -> String? {
        try requireAccess()
        return try await ContactStore.run { store throws(ContactsError) in
            let keys = [
                CNContactImageDataAvailableKey, CNContactImageDataKey,
                CNContactThumbnailImageDataKey,
            ]
            guard
                let contact = try ContactStore.contact(
                    id, keys: keys.map { $0 as any CNKeyDescriptor }, in: store)
            else { throw .notFound }
            guard contact.imageDataAvailable,
                let data = contact.imageData ?? contact.thumbnailImageData
            else { return nil }
            return try PictureCache.write(data, of: id)
        }
    }

    func add(contact: ContactDetails) async throws(ContactsError) -> String {
        let details = try ContactText.checked(contact, adding: true)
        try requireAccess()
        return try await ContactStore.run { store throws(ContactsError) in
            let added = CNMutableContact()
            ContactFields.write(details, to: added)
            let request = CNSaveRequest()
            request.add(added, toContainerWithIdentifier: nil)
            try ContactStore.save(request, in: store)
            return added.identifier
        }
    }

    func update(id: String, contact: ContactDetails) async throws(ContactsError) {
        let details = try ContactText.checked(contact, adding: false)
        try requireAccess()
        try await ContactStore.run { store throws(ContactsError) in
            let changed = try ContactStore.mutable(id, in: store)
            ContactFields.write(details, to: changed)
            let request = CNSaveRequest()
            request.update(changed)
            try ContactStore.save(request, in: store)
        }
    }

    func remove(id: String) async throws(ContactsError) {
        try requireAccess()
        try await ContactStore.run { store throws(ContactsError) in
            let request = CNSaveRequest()
            request.delete(try ContactStore.mutable(id, in: store))
            try ContactStore.save(request, in: store)
        }
    }

    func showNew(contact: ContactDetails?) async throws(ContactsError) -> Bool {
        let details = try ContactText.checked(contact, adding: false)
        return try await ContactScreens.create(details)
    }

    func changed() -> AsyncStream<ContactsChange> { changes.stream() }

    private func requireAccess() throws(ContactsError) {
        changes.startIfAllowed()
        guard ContactStore.allowsReading else { throw .permissionDenied }
    }
}

/// The device's contacts. `CNContactStore` may be used from any thread.
enum ContactStore {
    nonisolated(unsafe) static let shared = CNContactStore()

    static var access: ContactsPermission {
        let status = CNContactStore.authorizationStatus(for: .contacts)
        if #available(iOS 18, *), status == .limited { return .limited }
        switch status {
        case .authorized: return .granted
        case .notDetermined: return .notAsked
        default: return .denied
        }
    }

    static var allowsReading: Bool {
        let access = access
        return access == .granted || access == .limited
    }

    /// Runs the store's blocking work where it holds back no other call.
    static func run<T: Sendable>(
        _ work: @escaping @Sendable (CNContactStore) throws(ContactsError) -> T
    ) async throws(ContactsError) -> T {
        let result = await Task.detached { () -> Result<T, ContactsError> in
            do throws(ContactsError) {
                return .success(try work(shared))
            } catch {
                return .failure(error)
            }
        }.value
        return try result.get()
    }

    static func list(_ query: ContactQuery, in store: CNContactStore) throws(ContactsError)
        -> [Contact]
    {
        let limit = query.limit.map(Int.init) ?? .max
        var skip = Int(query.offset ?? 0)
        guard limit > 0 else { return [] }
        let request = CNContactFetchRequest(keysToFetch: ContactFields.keys)
        request.sortOrder = .userDefault
        var found: [Contact] = []
        do {
            try store.enumerateContacts(with: request) { contact, stop in
                if let name = query.name, !name.isEmpty,
                    ContactFields.name(of: contact)
                        .range(of: name, options: .caseInsensitive) == nil
                {
                    return
                }
                guard skip == 0 else {
                    skip -= 1
                    return
                }
                found.append(ContactFields.read(contact))
                if found.count == limit { stop.pointee = true }
            }
        } catch {
            throw problem(error)
        }
        return found
    }

    static func contact(
        _ id: String, keys: [any CNKeyDescriptor], in store: CNContactStore
    ) throws(ContactsError) -> CNContact? {
        do {
            return try store.unifiedContact(withIdentifier: id, keysToFetch: keys)
        } catch {
            let problem = problem(error)
            if problem == .notFound { return nil }
            throw problem
        }
    }

    static func mutable(_ id: String, in store: CNContactStore) throws(ContactsError)
        -> CNMutableContact
    {
        guard let contact = try contact(id, keys: ContactFields.keys, in: store),
            let copy = contact.mutableCopy() as? CNMutableContact
        else { throw .notFound }
        return copy
    }

    static func save(_ request: CNSaveRequest, in store: CNContactStore) throws(ContactsError) {
        do {
            try store.execute(request)
        } catch {
            throw problem(error)
        }
    }

    private static func problem(_ error: any Error) -> ContactsError {
        switch (error as? CNError)?.code {
        case .authorizationDenied: .permissionDenied
        case .recordDoesNotExist: .notFound
        default: .failed(message: error.localizedDescription)
        }
    }
}

/// Pictures as files. A changed picture gets another name, so no view shows the old one.
private enum PictureCache {
    static func write(_ data: Data, of id: String) throws(ContactsError) -> String {
        let manager = FileManager.default
        let folder = manager.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("crosstive-contacts", isDirectory: true)
        let owner = digest(Data(id.utf8))
        let file = folder.appendingPathComponent("\(owner)-\(digest(data)).jpg")
        if manager.fileExists(atPath: file.path) { return file.absoluteString }
        do {
            try manager.createDirectory(at: folder, withIntermediateDirectories: true)
            for old in try manager.contentsOfDirectory(atPath: folder.path)
            where old.hasPrefix(owner) {
                try? manager.removeItem(at: folder.appendingPathComponent(old))
            }
            try data.write(to: file, options: .atomic)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        return file.absoluteString
    }

    private static func digest(_ data: Data) -> String {
        SHA256.hash(data: data).prefix(8).map { String(format: "%02x", $0) }.joined()
    }
}
