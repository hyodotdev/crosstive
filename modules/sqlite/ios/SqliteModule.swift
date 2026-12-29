import CrosstiveRuntime
import Foundation

/// The Swift implementation of the Sqlite module.
final class SqliteModule: SqliteSpec {
    private let lock = NSLock()
    private var opened: [String: Database] = [:]
    private let directory: URL

    init() throws {
        #if os(tvOS)
            // Apple TV gives an app no storage it keeps, so the caches hold the files.
            let place = FileManager.SearchPathDirectory.cachesDirectory
        #else
            let place = FileManager.SearchPathDirectory.applicationSupportDirectory
        #endif
        directory = try FileManager.default
            .url(for: place, in: .userDomainMask, appropriateFor: nil, create: true)
            .appendingPathComponent("crosstive/sqlite", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    }

    func run(database: String, sql: String, parameters: [Json]?)
        async throws(SqliteError) -> RunResult
    {
        try await named(database).use { connection throws(SqliteError) in
            try connection.run(sql, parameters ?? [])
        }
    }

    func query(database: String, sql: String, parameters: [Json]?)
        async throws(SqliteError) -> [[String: Json]]
    {
        try await named(database).use { connection throws(SqliteError) in
            try connection.query(sql, parameters ?? [])
        }
    }

    func transaction(database: String, statements: [Statement])
        async throws(SqliteError) -> [RunResult]
    {
        try await named(database).use { connection throws(SqliteError) in
            try connection.transaction(statements)
        }
    }

    func migrate(database: String, steps: [String]) async throws(SqliteError) -> UInt32 {
        try await named(database).use { connection throws(SqliteError) in
            try connection.migrate(steps)
        }
    }

    func close(database: String) async throws(SqliteError) {
        try await named(database).close()
    }

    func remove(database: String) async throws(SqliteError) {
        try await named(database).remove()
    }

    func databases() async throws(SqliteError) -> [String] {
        do {
            return try FileManager.default.contentsOfDirectory(atPath: directory.path)
                .filter { $0.hasSuffix(Database.suffix) }
                .map { String($0.dropLast(Database.suffix.count)) }
                .sorted()
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    func importFile(
        database: String, from: String, options: ImportOptions
    ) async throws(SqliteError) {
        try await named(database).importFile(Self.file(from), replaces: options.replace == true)
    }

    func exportFile(database: String, to: String) async throws(SqliteError) {
        try await named(database).exportFile(Self.file(to))
    }

    private static func file(_ uri: String) throws(SqliteError) -> URL {
        guard let file = URL(string: uri), file.isFileURL else {
            throw .invalidInput(message: "\(uri) is not a file:// URI.")
        }
        return file
    }

    // What the JavaScript that is gone left open, such as a transaction, ends here.
    func javaScriptStopped() {
        for database in lock.withLock({ Array(opened.values) }) { database.closeLater() }
    }

    private func named(_ name: String) throws(SqliteError) -> Database {
        let isAllowed = name.utf8.allSatisfy { byte in
            switch UnicodeScalar(byte) {
            case "a"..."z", "A"..."Z", "0"..."9", "-", "_", ".": true
            default: false
            }
        }
        guard isAllowed, let first = name.first, first != "." else {
            throw .invalidInput(message: "`\(name)` cannot name a database.")
        }
        return lock.withLock {
            if let database = opened[name] { return database }
            let database = Database(directory.appendingPathComponent(name + Database.suffix))
            opened[name] = database
            return database
        }
    }
}

/// A database file and the queue that runs its calls one at a time.
private final class Database: @unchecked Sendable {
    /// Keeps `notes-wal`, a database, apart from the log SQLite writes for `notes`.
    static let suffix = ".sqlite"
    /// What SQLite writes next to a database, after its name.
    private static let companions = ["-journal", "-wal", "-shm"]

    private let file: URL
    private let queue: DispatchQueue
    /// Open from the first call to `close`. Used on `queue` only.
    private var connection: Connection?

    init(_ file: URL) {
        self.file = file
        queue = DispatchQueue(label: "crosstive.sqlite", qos: .userInitiated)
    }

    func use<Value: Sendable>(
        _ work: @escaping @Sendable (Connection) throws(SqliteError) -> Value
    ) async throws(SqliteError) -> Value {
        try await inTurn { () throws(SqliteError) in
            if let connection = self.connection { return try work(connection) }
            let connection = try Connection(self.file)
            self.connection = connection
            return try work(connection)
        }
    }

    func close() async throws(SqliteError) {
        try await inTurn { self.connection = nil }
    }

    func closeLater() {
        queue.async { self.connection = nil }
    }

    func remove() async throws(SqliteError) {
        try await inTurn { () throws(SqliteError) in
            self.connection = nil
            try self.deleteFiles([""] + Self.companions)
        }
    }

    private func deleteFiles(_ endings: [String]) throws(SqliteError) {
        for ending in endings {
            do {
                try FileManager.default.removeItem(atPath: file.path + ending)
            } catch CocoaError.fileNoSuchFile {
                continue
            } catch {
                throw .failed(message: error.localizedDescription)
            }
        }
    }

    /// Works on a copy, so only a file that SQLite can read becomes a database.
    func importFile(_ source: URL, replaces: Bool) async throws(SqliteError) {
        try await inTurn { () throws(SqliteError) in
            let files = FileManager.default
            guard replaces || !files.fileExists(atPath: self.file.path) else { throw .exists }
            let directory = files.temporaryDirectory
                .appendingPathComponent("crosstive-sqlite-\(UUID().uuidString)", isDirectory: true)
            defer { try? files.removeItem(at: directory) }
            let copy = directory.appendingPathComponent("copy").path
            try Self.copy(source.resolvingSymlinksInPath().path, to: copy, in: directory)
            do throws(SqliteError) {
                // Takes in what the source's `-wal` or `-journal` holds.
                let connection = try Connection(URL(fileURLWithPath: copy))
                _ = try connection.query("SELECT count(*) FROM sqlite_schema", [])
                // Puts everything in the one file.
                _ = try connection.query("PRAGMA journal_mode = DELETE", [])
            } catch {
                guard case .failed(let message) = error else { throw error }
                throw .unreadable(message: message)
            }
            // Closing moved the log of the database into it. SQLite would read it into the new one.
            self.connection = nil
            try self.deleteFiles(Self.companions)
            guard rename(copy, self.file.path) == 0 else {
                throw .failed(message: String(cString: strerror(errno)))
            }
        }
    }

    private static func copy(_ source: String, to copy: String, in directory: URL)
        throws(SqliteError)
    {
        let files = FileManager.default
        var isDirectory: ObjCBool = false
        guard files.fileExists(atPath: source, isDirectory: &isDirectory), !isDirectory.boolValue
        else { throw .unreadable(message: "There is no file \(source).") }
        // SQLite would take an empty file for a new database.
        guard (try? files.attributesOfItem(atPath: source))?[.size] as? Int != 0 else {
            throw .unreadable(message: "The file is empty.")
        }
        do {
            try files.createDirectory(at: directory, withIntermediateDirectories: true)
            for ending in ["", "-journal", "-wal"]
            where ending.isEmpty || files.fileExists(atPath: source + ending) {
                try files.copyItem(atPath: source + ending, toPath: copy + ending)
                // A file the app came with may be read-only.
                try files.setAttributes([.posixPermissions: 0o644], ofItemAtPath: copy + ending)
            }
        } catch {
            throw .unreadable(message: error.localizedDescription)
        }
    }

    func exportFile(_ target: URL) async throws(SqliteError) {
        try await use { connection throws(SqliteError) in
            let files = FileManager.default
            let directory = target.deletingLastPathComponent()
            var isDirectory: ObjCBool = false
            guard files.fileExists(atPath: directory.path, isDirectory: &isDirectory),
                isDirectory.boolValue
            else { throw .invalidInput(message: "There is no directory \(directory.path).") }
            guard
                !files.fileExists(atPath: target.path, isDirectory: &isDirectory)
                    || !isDirectory.boolValue
            else { throw .invalidInput(message: "\(target.path) is a directory.") }
            // Next to the target, so a rename replaces it once it is complete.
            let part = directory.appendingPathComponent(".\(UUID().uuidString)").path
            defer { try? files.removeItem(atPath: part) }
            _ = try connection.run("VACUUM INTO ?", [.string(part)])
            // SQLite would read the log of the file that was there into the new one.
            for ending in Self.companions { try? files.removeItem(atPath: target.path + ending) }
            guard rename(part, target.path) == 0 else {
                throw .failed(message: String(cString: strerror(errno)))
            }
        }
    }

    private func inTurn<Value: Sendable>(
        _ work: @escaping @Sendable () throws(SqliteError) -> Value
    ) async throws(SqliteError) -> Value {
        let result: Result<Value, SqliteError> = await withCheckedContinuation { waiting in
            queue.async { waiting.resume(returning: Result(catching: work)) }
        }
        return try result.get()
    }
}
