#if os(iOS)
    import Foundation

    /// A report as it is stored.
    struct StoredReport: Codable {
        enum Kind: String, Codable {
            case crash, hang, memory, slowStart, resources, diskWrites
        }

        var id = UUID().uuidString
        var kind = Kind.crash
        let at: Date
        let version: String
        var message: String?
        var durationMs: Double?
        var stack: String?

        init(at: Date, version: String) {
            self.at = at
            self.version = version
        }

        var report: DiagnosticReport {
            let kind: DiagnosticKind =
                switch self.kind {
                case .crash: .crash
                case .hang: .hang
                case .memory: .memory
                case .slowStart: .slowStart
                case .resources: .resources
                case .diskWrites: .diskWrites
                }
            return DiagnosticReport(
                id: id, kind: kind, atMs: at.timeIntervalSince1970 * 1000, appVersion: version,
                message: message, durationMs: durationMs, stack: stack)
        }
    }

    /// Keeps the reports, one file each, until the app removes them.
    final class ReportStore: @unchecked Sendable {
        /// An app that never asks must not fill the device.
        private static let limit = 50

        private let lock = NSLock()
        private let directory = FileManager.default.urls(
            for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("crosstive-diagnostics", isDirectory: true)

        func add(_ reports: [StoredReport]) {
            lock.withLock {
                do {
                    try FileManager.default.createDirectory(
                        at: directory, withIntermediateDirectories: true)
                    for report in reports {
                        try JSONEncoder().encode(report).write(
                            to: file(report.id), options: .atomic)
                    }
                } catch {
                    NSLog("Crosstive could not store a diagnostic report: %@", "\(error)")
                }
                for old in read().dropLast(Self.limit) { delete(old.id) }
            }
        }

        /// The oldest first.
        func all() -> [StoredReport] { lock.withLock { read() } }

        func remove(_ ids: [String]) { lock.withLock { ids.forEach(delete) } }

        private func read() -> [StoredReport] {
            let files =
                (try? FileManager.default.contentsOfDirectory(
                    at: directory, includingPropertiesForKeys: nil)) ?? []
            return files.compactMap { file in
                (try? Data(contentsOf: file)).flatMap {
                    try? JSONDecoder().decode(StoredReport.self, from: $0)
                }
            }.sorted { $0.at < $1.at }
        }

        private func delete(_ id: String) {
            // An ID comes from JavaScript, and must not name another place.
            guard UUID(uuidString: id) != nil else { return }
            try? FileManager.default.removeItem(at: file(id))
        }

        private func file(_ id: String) -> URL {
            directory.appendingPathComponent(id).appendingPathExtension("json")
        }
    }
#endif
