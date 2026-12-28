import Foundation
import Security

/// The Swift implementation of the SecureStore module.
final class SecureStoreModule: SecureStoreSpec {
    /// Held while `set` looks for the item and adds it.
    private let lock = NSLock()

    init() {}

    private static let service = "\(Bundle.main.bundleIdentifier ?? "app").crosstive.secure-store"

    func get(key: String) async throws(SecureStoreError) -> String? {
        try read(item(key))
    }

    func set(key: String, value: String) async throws(SecureStoreError) {
        let data = [kSecValueData: Data(value.utf8)] as [CFString: Any]
        let status = lock.withLock {
            let updated = SecItemUpdate(item(key) as CFDictionary, data as CFDictionary)
            guard updated == errSecItemNotFound else { return updated }
            return SecItemAdd(item(key).merging(data) { $1 } as CFDictionary, nil)
        }
        try check(status)
    }

    func remove(key: String) async throws(SecureStoreError) {
        try delete(item(key))
    }

    func importFromExpo(key: String) async throws(SecureStoreError) -> String? {
        // expo-secure-store's default service, and the one its first versions used.
        let sources = ["app:no-auth", "app"].map { expoItem(key, service: $0) }
        var value = try read(item(key))
        if value == nil {
            for source in sources where value == nil { value = try read(source) }
            guard let found = value else { return nil }
            try await set(key: key, value: found)
        }
        // Only after the value is safe here, so an interrupted import loses nothing.
        for source in sources { try delete(source) }
        return value
    }

    private func item(_ key: String) -> [CFString: Any] {
        [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: Self.service,
            kSecAttrAccount: key,
        ]
    }

    private func expoItem(_ key: String, service: String) -> [CFString: Any] {
        // Expo stores the account as data, which the Keychain does not match with text.
        [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: service,
            kSecAttrGeneric: Data(key.utf8),
            kSecAttrAccount: Data(key.utf8),
        ]
    }

    private func read(_ item: [CFString: Any]) throws(SecureStoreError) -> String? {
        var result: CFTypeRef?
        let query = item.merging([kSecReturnData: true, kSecMatchLimit: kSecMatchLimitOne]) { $1 }
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        try check(status)
        return (result as? Data).flatMap { String(data: $0, encoding: .utf8) }
    }

    private func delete(_ item: [CFString: Any]) throws(SecureStoreError) {
        let status = SecItemDelete(item as CFDictionary)
        if status != errSecItemNotFound { try check(status) }
    }

    private func check(_ status: OSStatus) throws(SecureStoreError) {
        switch status {
        case errSecSuccess: return
        case errSecInteractionNotAllowed: throw .locked
        default:
            let message = SecCopyErrorMessageString(status, nil) as String?
            throw .failed(message: message ?? "Keychain error \(status)")
        }
    }
}
