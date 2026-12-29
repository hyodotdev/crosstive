import CrosstiveRuntime
import Foundation
import SQLite3

/// One open database. Its owner uses it from one queue.
final class Connection {
    /// Tells SQLite to copy a value before the call returns.
    private static let copied = unsafeBitCast(-1, to: sqlite3_destructor_type.self)
    /// The largest integer up to which JavaScript numbers hold every one.
    private static let safeInteger: Int64 = 9_007_199_254_740_991

    private let handle: OpaquePointer

    init(_ file: URL) throws(SqliteError) {
        var opened: OpaquePointer?
        let flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX
        let code = sqlite3_open_v2(file.path, &opened, flags, nil)
        guard let opened else { throw .failed(message: String(cString: sqlite3_errstr(code))) }
        // From here on, a throw runs `deinit`, which closes it.
        handle = opened
        guard code == SQLITE_OK else { throw failure(code) }
        sqlite3_busy_timeout(handle, 5000)
        try execute("PRAGMA journal_mode = WAL")
        try execute("PRAGMA foreign_keys = ON")
    }

    deinit {
        // Rolls back a transaction that is still open.
        sqlite3_close_v2(handle)
    }

    func run(_ sql: String, _ parameters: [Json]) throws(SqliteError) -> RunResult {
        let before = sqlite3_total_changes(handle)
        let statement = try prepare(sql, parameters)
        defer { sqlite3_finalize(statement) }
        while try step(statement) {}
        // A statement that changes no rows leaves the count of the one before it.
        let changes = sqlite3_total_changes(handle) == before ? 0 : sqlite3_changes(handle)
        return RunResult(
            changes: UInt32(clamping: changes),
            lastInsertId: Double(sqlite3_last_insert_rowid(handle)))
    }

    func query(_ sql: String, _ parameters: [Json]) throws(SqliteError) -> [[String: Json]] {
        let statement = try prepare(sql, parameters)
        defer { sqlite3_finalize(statement) }
        var rows: [[String: Json]] = []
        var names: [String] = []
        while try step(statement) {
            // Read after the first step, which may prepare the statement again.
            if rows.isEmpty {
                names = (0..<sqlite3_column_count(statement)).map {
                    String(cString: sqlite3_column_name(statement, $0))
                }
            }
            var row = [String: Json](minimumCapacity: names.count)
            for (index, name) in names.enumerated() {
                row[name] = value(statement, Int32(index))
            }
            rows.append(row)
        }
        return rows
    }

    func transaction(_ statements: [Statement]) throws(SqliteError) -> [RunResult] {
        try atomically { () throws(SqliteError) in
            var results: [RunResult] = []
            for statement in statements {
                results.append(try run(statement.sql, statement.parameters ?? []))
            }
            return results
        }
    }

    func migrate(_ steps: [String]) throws(SqliteError) -> UInt32 {
        let done = try version()
        guard done >= 0 else {
            throw .failed(message: "`user_version` is \(done), not a count of steps.")
        }
        guard done <= steps.count else { throw .newerDatabase }
        guard done < steps.count else { return 0 }
        try atomically { () throws(SqliteError) in
            for (index, step) in steps.enumerated().dropFirst(done) {
                do throws(SqliteError) {
                    try runAll(step)
                } catch {
                    throw error.prefixed("Step \(index + 1): ")
                }
            }
            try execute("PRAGMA user_version = \(steps.count)")
        }
        return UInt32(steps.count - done)
    }

    private func version() throws(SqliteError) -> Int {
        let statement = try prepare("PRAGMA user_version", [])
        defer { sqlite3_finalize(statement) }
        return try step(statement) ? Int(sqlite3_column_int(statement, 0)) : 0
    }

    /// Runs `work` in one transaction, which a throw rolls back.
    private func atomically<Value>(_ work: () throws(SqliteError) -> Value)
        throws(SqliteError) -> Value
    {
        try execute("BEGIN IMMEDIATE")
        do throws(SqliteError) {
            // A COMMIT inside the work would end the transaction half way.
            sqlite3_set_authorizer(
                handle,
                { _, action, _, _, _, _ in
                    action == SQLITE_TRANSACTION ? SQLITE_DENY : SQLITE_OK
                }, nil)
            defer { sqlite3_set_authorizer(handle, nil, nil) }
            let value = try work()
            sqlite3_set_authorizer(handle, nil, nil)
            try execute("COMMIT")
            return value
        } catch {
            // Some errors, such as a full disk, have rolled it back already.
            if sqlite3_get_autocommit(handle) == 0 { try? execute("ROLLBACK") }
            throw error
        }
    }

    private func execute(_ sql: String) throws(SqliteError) {
        let code = sqlite3_exec(handle, sql, nil, nil, nil)
        guard code == SQLITE_OK else { throw failure(code) }
    }

    /// Runs every statement of `sql`.
    private func runAll(_ sql: String) throws(SqliteError) {
        var text = Script(sql)
        while let statement = try next(&text) {
            defer { sqlite3_finalize(statement) }
            while try step(statement) {}
        }
    }

    /// SQL and how far it was prepared.
    private struct Script {
        /// Ends with a zero, so SQLite reads it in place.
        let bytes: [UInt8]
        var position = 0

        init(_ sql: String) { bytes = Array(sql.utf8) + [0] }
    }

    /// Prepares the next statement of `script`. `nil` when only spaces and comments are left.
    private func next(_ script: inout Script) throws(SqliteError) -> OpaquePointer? {
        while script.position < script.bytes.count - 1 {
            let start = script.position
            var statement: OpaquePointer?
            var end = start
            let code = script.bytes.withUnsafeBytes { bytes in
                let text = bytes.bindMemory(to: CChar.self)
                var tail: UnsafePointer<CChar>?
                let code = sqlite3_prepare_v2(
                    handle, text.baseAddress! + start, Int32(clamping: text.count - start),
                    &statement, &tail)
                if let tail { end = tail - text.baseAddress! }
                return code
            }
            guard code == SQLITE_OK else { throw failure(code) }
            // SQLite stops at a zero inside the text.
            script.position = end > start ? end : script.bytes.count
            if let statement { return statement }
        }
        return nil
    }

    /// Prepares the one statement of `sql` with its parameters. The caller finalizes it.
    private func prepare(_ sql: String, _ parameters: [Json])
        throws(SqliteError) -> OpaquePointer
    {
        var script = Script(sql)
        guard let statement = try next(&script) else {
            throw .invalidInput(message: "The SQL holds no statement.")
        }
        do throws(SqliteError) {
            guard isEnd(&script) else {
                throw .invalidInput(message: "The SQL holds more than one statement.")
            }
            let expected = Int(sqlite3_bind_parameter_count(statement))
            guard expected == parameters.count else {
                throw .invalidInput(
                    message: "\(parameters.count) given, and the SQL takes \(expected).")
            }
            for (index, parameter) in parameters.enumerated() {
                try bind(parameter, to: statement, Int32(index + 1))
            }
            return statement
        } catch {
            sqlite3_finalize(statement)
            throw error
        }
    }

    /// Whether no statement follows. One that does not compile counts as one.
    private func isEnd(_ script: inout Script) -> Bool {
        do {
            guard let statement = try next(&script) else { return true }
            sqlite3_finalize(statement)
            return false
        } catch {
            return false
        }
    }

    private func bind(_ value: Json, to statement: OpaquePointer, _ index: Int32)
        throws(SqliteError)
    {
        let code: Int32
        switch value {
        case .null:
            code = sqlite3_bind_null(statement, index)
        case .bool(let value):
            code = sqlite3_bind_int64(statement, index, value ? 1 : 0)
        case .number(let value):
            if let integer = Int64(exactly: value) {
                code = sqlite3_bind_int64(statement, index, integer)
            } else {
                code = sqlite3_bind_double(statement, index, value)
            }
        case .string(let value):
            code = sqlite3_bind_text(
                statement, index, value, Int32(clamping: value.utf8.count), Self.copied)
        case .object(let fields):
            guard let text = fields["base64"]?.stringValue else {
                throw .invalidInput(
                    message: "Parameter \(index) is an object without `base64`.")
            }
            guard let data = Data(base64Encoded: text) else {
                throw .invalidInput(message: "Parameter \(index) is not valid base64.")
            }
            code = data.withUnsafeBytes { bytes in
                // An empty buffer has no address, which SQLite would store as NULL.
                bytes.isEmpty
                    ? sqlite3_bind_zeroblob(statement, index, 0)
                    : sqlite3_bind_blob(
                        statement, index, bytes.baseAddress, Int32(clamping: bytes.count),
                        Self.copied)
            }
        case .array:
            throw .invalidInput(message: "Parameter \(index) is a list.")
        }
        guard code == SQLITE_OK else { throw failure(code) }
    }

    /// Moves to the next row. `false` when there is none.
    private func step(_ statement: OpaquePointer) throws(SqliteError) -> Bool {
        let code = sqlite3_step(statement)
        switch code {
        case SQLITE_ROW: return true
        case SQLITE_DONE: return false
        default: throw failure(code)
        }
    }

    private func value(_ statement: OpaquePointer, _ column: Int32) -> Json {
        switch sqlite3_column_type(statement, column) {
        case SQLITE_INTEGER:
            let value = sqlite3_column_int64(statement, column)
            let isSafe = (-Self.safeInteger...Self.safeInteger).contains(value)
            return isSafe ? .number(Double(value)) : .string(String(value))
        case SQLITE_FLOAT:
            let value = sqlite3_column_double(statement, column)
            return value.isFinite ? .number(value) : .null
        case SQLITE_TEXT:
            let text = sqlite3_column_text(statement, column)
            let count = Int(sqlite3_column_bytes(statement, column))
            return .string(
                String(decoding: UnsafeBufferPointer(start: text, count: count), as: UTF8.self))
        case SQLITE_BLOB:
            let bytes = sqlite3_column_blob(statement, column)
            let count = Int(sqlite3_column_bytes(statement, column))
            let data = bytes.map { Data(bytes: $0, count: count) } ?? Data()
            return .object(["base64": .string(data.base64EncodedString())])
        default:
            return .null
        }
    }

    private func failure(_ code: Int32) -> SqliteError {
        // The low byte is the kind; the rest says which constraint.
        switch code & 0xff {
        case SQLITE_CONSTRAINT:
            return .constraint(message: String(cString: sqlite3_errmsg(handle)))
        case SQLITE_AUTH:
            return .invalidInput(message: "A transaction holds no BEGIN, COMMIT, END, or ROLLBACK.")
        default:
            return .failed(message: String(cString: sqlite3_errmsg(handle)))
        }
    }
}

extension SqliteError {
    /// The error with `text` before SQLite's message.
    fileprivate func prefixed(_ text: String) -> SqliteError {
        switch self {
        case .constraint(let message): .constraint(message: text + message)
        case .failed(let message): .failed(message: text + message)
        case .invalidInput(let message): .invalidInput(message: text + message)
        default: self
        }
    }
}
