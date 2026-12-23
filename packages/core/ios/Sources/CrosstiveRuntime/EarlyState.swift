#if os(iOS)
    import Foundation

    /// What a module keeps between launches and needs right at the start. After a restart of the
    /// device iOS can start the app before the first unlock, when `UserDefaults` and other files
    /// read as empty. This file has no protection, so keep nothing private in it.
    public struct EarlyState<Value: Codable>: Sendable {
        private let name: String

        public init(_ name: String) { self.name = name }

        public func load() -> Value? {
            guard let file = try? file(), let data = try? Data(contentsOf: file) else { return nil }
            return try? JSONDecoder().decode(Value.self, from: data)
        }

        public func save(_ value: Value) {
            guard let file = try? file(), let data = try? JSONEncoder().encode(value) else {
                return
            }
            try? data.write(to: file, options: [.atomic, .noFileProtection])
        }

        private func file() throws -> URL {
            let folder = try FileManager.default.url(
                for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil,
                create: true
            ).appendingPathComponent("crosstive-state", isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            return folder.appendingPathComponent("\(name).json")
        }
    }
#endif
