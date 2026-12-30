import Foundation

/// Writes the answer to another file, which then replaces the one asked for.
final class Download: Work, @unchecked Sendable {
    private(set) var size: Int64 = 0
    private(set) var startsAgain = false
    private let destination: URL
    private let kept: Kept?
    /// The version of the kept part when the request asks only for the rest.
    private var version: String?
    private let temporary = Parts.file()
    private var part: URL
    private var output: FileHandle?
    private var total: Int64?

    /// Goes on from `kept`, and leaves there what arrives.
    init(to destination: URL, kept: Kept?) {
        self.destination = destination
        self.kept = kept
        part = temporary
    }

    // Finds out about a file it cannot write before anything is downloaded.
    func prepare(
        _ session: URLSession, _ request: URLRequest, isCancelled: () -> Bool
    ) throws(TransferError) -> URLSessionTask {
        let files = FileManager.default
        let directory = destination.deletingLastPathComponent().path
        var isDirectory: ObjCBool = false
        guard files.fileExists(atPath: directory, isDirectory: &isDirectory), isDirectory.boolValue
        else { throw .unwritable(message: "There is no directory \(directory).") }
        guard files.isWritableFile(atPath: directory) else {
            throw .unwritable(message: "The app cannot write to \(directory).")
        }
        if files.fileExists(atPath: destination.path, isDirectory: &isDirectory),
            isDirectory.boolValue
        {
            throw .unwritable(message: "\(destination.path) is a directory.")
        }
        startsAgain = false
        version = nil
        guard let kept else { return session.dataTask(with: request) }
        var request = request
        // A part of a compressed file could not go on.
        request.setValue("identity", forHTTPHeaderField: "Accept-Encoding")
        if let state = kept.state() {
            size = state.size
            version = state.version
            request.setValue("bytes=\(size)-", forHTTPHeaderField: "Range")
            // Another version of the file comes whole.
            request.setValue(state.version, forHTTPHeaderField: "If-Range")
        }
        return session.dataTask(with: request)
    }

    func accept(_ response: HTTPURLResponse) throws(TransferError) {
        let status = response.statusCode
        if let kept, let version, [206, 412, 416].contains(status) {
            guard let whole = Kept.total(of: response, from: size, version: version) else {
                kept.remove()
                startsAgain = true
                throw .httpStatus(status: UInt32(status))
            }
            total = whole
            part = kept.part
        } else {
            guard (200..<300).contains(status) else { throw .httpStatus(status: UInt32(status)) }
            size = 0
            let length = response.expectedContentLength
            total = !response.isEncoded && length >= 0 ? length : nil
        }
        do {
            if size == 0 { try makePart(for: response) }
            output = try FileHandle(forWritingTo: part)
            try output?.seekToEnd()
        } catch {
            throw .unwritable(message: error.localizedDescription)
        }
    }

    /// Makes an empty file for a whole answer: one to keep, if the rest could be asked for later.
    private func makePart(for response: HTTPURLResponse) throws {
        if let kept, response.statusCode == 200, !response.isEncoded,
            let version = Kept.version(of: response)
        {
            try kept.begin(version)
            part = kept.part
        } else {
            kept?.remove()
            try Data().write(to: temporary)
            part = temporary
        }
    }

    func receive(_ data: Data) throws(TransferError) -> Amount? {
        do {
            try output?.write(contentsOf: data)
        } catch {
            throw .unwritable(message: error.localizedDescription)
        }
        size += Int64(data.count)
        // `finish` tells the end, once the file is in its place.
        return size == total ? nil : Amount(bytes: size, total: total)
    }

    func sent(_ bytes: Int64, of total: Int64) -> Amount? { nil }

    func finish() throws(TransferError) -> Int64? {
        do {
            try output?.close()
        } catch {
            throw .unwritable(message: error.localizedDescription)
        }
        output = nil
        guard rename(part.path, destination.path) == 0 else {
            throw .unwritable(message: String(cString: strerror(errno)))
        }
        kept?.remove()
        return size
    }

    func cleanUp() {
        try? output?.close()
        output = nil
        try? FileManager.default.removeItem(at: temporary)
    }
}

/// Sends a file, alone or in a form, and keeps the answer.
final class Upload: Work, @unchecked Sendable {
    let startsAgain = false
    private let file: URL
    private let form: Form?
    private let part = Parts.file()
    private var size: Int64 = 0
    private var total: Int64 = 0
    private var body = Data()

    init(of file: URL, form: Form?) {
        self.file = file
        self.form = form
    }

    func prepare(
        _ session: URLSession, _ request: URLRequest, isCancelled: () -> Bool
    ) throws(TransferError) -> URLSessionTask {
        let isFile = try? file.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile
        guard isFile == true, FileManager.default.isReadableFile(atPath: file.path) else {
            throw .unreadable
        }
        // URLSession sends a whole file with its length, so the form becomes one.
        if let form { try form.write(file, to: part, isCancelled: isCancelled) }
        let body = form == nil ? file : part
        // A server may answer before the first `sent`.
        total = Int64((try? body.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0)
        return session.uploadTask(with: request, fromFile: body)
    }

    func accept(_ response: HTTPURLResponse) {}

    func receive(_ data: Data) -> Amount? {
        body.append(data)
        return nil
    }

    func sent(_ bytes: Int64, of total: Int64) -> Amount? {
        size = bytes
        self.total = total
        return Amount(bytes: bytes, total: total > 0 ? total : nil)
    }

    // A server may answer before it has everything.
    func finish() -> Int64? { size == total ? size : nil }

    func cleanUp() {
        try? FileManager.default.removeItem(at: part)
    }

    /// The answer as text, in the server's encoding or UTF-8.
    func answer(encoding name: String?) -> String {
        if let name {
            let encoding = CFStringConvertIANACharSetNameToEncoding(name as CFString)
            if encoding != kCFStringEncodingInvalidId,
                let text = String(
                    data: body,
                    encoding: .init(rawValue: CFStringConvertEncodingToNSStringEncoding(encoding)))
            {
                return text
            }
        }
        return String(decoding: body, as: UTF8.self)
    }
}

/// A `multipart/form-data` body that holds one file.
struct Form {
    let contentType: String
    private let start: Data
    private let end: Data

    init(fields: [String: String], field: String, fileName: String, mimeType: String) {
        let boundary = "crosstive-\(UUID().uuidString)"
        var text = ""
        for (name, value) in fields.sorted(by: { $0.key < $1.key }) {
            text += "--\(boundary)\r\n"
            text += "Content-Disposition: form-data; name=\"\(Self.escaped(name))\"\r\n\r\n"
            text += "\(value)\r\n"
        }
        text += "--\(boundary)\r\nContent-Disposition: form-data; name=\"\(Self.escaped(field))\"; "
        text += "filename=\"\(Self.escaped(fileName))\"\r\nContent-Type: \(mimeType)\r\n\r\n"
        start = Data(text.utf8)
        end = Data("\r\n--\(boundary)--\r\n".utf8)
        contentType = "multipart/form-data; boundary=\(boundary)"
    }

    /// Writes the form with `file` in it to `part`.
    func write(_ file: URL, to part: URL, isCancelled: () -> Bool) throws(TransferError) {
        guard let input = try? FileHandle(forReadingFrom: file) else { throw .unreadable }
        defer { try? input.close() }
        do {
            try start.write(to: part)
            let output = try FileHandle(forWritingTo: part)
            defer { try? output.close() }
            try output.seekToEnd()
            var isAtEnd = false
            while !isAtEnd && !isCancelled() {
                try autoreleasepool {
                    let data: Data?
                    do {
                        data = try input.read(upToCount: 1 << 18)
                    } catch {
                        throw TransferError.unreadable
                    }
                    try output.write(contentsOf: data ?? Data())
                    isAtEnd = data?.isEmpty ?? true
                }
            }
            try output.write(contentsOf: end)
        } catch let error as TransferError {
            throw error
        } catch {
            throw .unwritable(message: error.localizedDescription)
        }
    }

    /// Writes a name the way browsers do.
    private static func escaped(_ name: String) -> String {
        name.replacingOccurrences(of: "\r", with: "%0D")
            .replacingOccurrences(of: "\n", with: "%0A")
            .replacingOccurrences(of: "\"", with: "%22")
    }
}

/// The temporary files of running transfers.
enum Parts {
    private static let directory = FileManager.default.temporaryDirectory
        .appendingPathComponent("crosstive-transfer", isDirectory: true)

    /// Deletes what a process that ended left there.
    static func clear() {
        try? FileManager.default.removeItem(at: directory)
    }

    static func file() -> URL {
        // Without the directory, the first write to the file reports why.
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        return directory.appendingPathComponent(UUID().uuidString)
    }
}
