import CrosstiveRuntime
import Foundation

/// What `updates` in `crosstive.json` says, from `Info.plist`, and which app this is.
struct UpdateSettings: Sendable {
    let url: URL
    let publicKey: Data
    let channel: String
    let runtime: String
    let isAutomatic: Bool

    init?() {
        guard
            let values = Bundle.main.object(forInfoDictionaryKey: "CrosstiveUpdates")
                as? [String: Any],
            let url = (values["url"] as? String).flatMap(URL.init(string:)),
            let publicKey = (values["publicKey"] as? String).flatMap({ Data(base64Encoded: $0) }),
            let channel = values["channel"] as? String,
            let runtime = values["runtime"] as? String
        else { return nil }
        self.url = url
        self.publicKey = publicKey
        self.channel = channel
        self.runtime = runtime
        isAutomatic = values["automatic"] as? Bool ?? true
    }
}

/// The signed text of an update.
struct Manifest: Codable, Equatable, Sendable {
    struct File: Codable, Equatable, Sendable {
        let path: String
        let sha256: String
        let size: Int64
    }

    let id: String
    let created: Double
    let platform: String
    let runtime: String
    let channel: String
    /// The version of the app it was made from.
    let version: String
    let build: String
    let message: String?
    /// The path of the JavaScript in `files`. Missing in one that goes back to the app's own.
    let bundle: String?
    let files: [File]

    /// Whether it was made before the store version that is installed, which has newer JavaScript.
    var isOlderThanApp: Bool {
        let info = Bundle.main.infoDictionary
        let own = (
            info?["CFBundleShortVersionString"] as? String ?? "",
            info?["CFBundleVersion"] as? String ?? ""
        )
        let byVersion = version.compare(own.0, options: .numeric)
        guard byVersion == .orderedSame else { return byVersion == .orderedAscending }
        return build.compare(own.1, options: .numeric) == .orderedAscending
    }
}

/// The updates on the device, and which of them runs.
///
/// An update is on trial until its first screen stayed for `trial` seconds. If
/// the app ends during the trial, other than by the user leaving it, the next
/// start takes the update back.
final class UpdateStore: @unchecked Sendable {
    /// How long the first screen of an update must stay.
    static let trial: TimeInterval = 10

    private struct State: Codable {
        var channel: String?
        /// When the newest update that was accepted was made. An older one is not taken again.
        var newest: Double = 0
        /// The native code that `newest` counts for. Older versions of the module did not store it.
        var runtime: String?
        /// Chosen at the last start; missing for the JavaScript in the app.
        var running: Manifest?
        /// Runs from the next start.
        var next: Manifest?
        /// The last one that passed its trial.
        var proven: Manifest?
        var isOnTrial = false
        var failed: [String] = []
    }

    private let lock = NSLock()
    private var state: State
    private var wasChosen = false
    private var channelChanges = 0
    private let directory: URL
    private let runtime: String

    init(runtime: String) {
        self.runtime = runtime
        #if os(tvOS)
            // The only place an Apple TV app can write files to.
            let place = FileManager.SearchPathDirectory.cachesDirectory
        #else
            let place = FileManager.SearchPathDirectory.applicationSupportDirectory
        #endif
        directory = FileManager.default.urls(for: place, in: .userDomainMask)[0]
            .appendingPathComponent("crosstive-updates", isDirectory: true)
        let stored = try? Data(contentsOf: directory.appendingPathComponent("state.json"))
        state = stored.flatMap { try? JSONDecoder().decode(State.self, from: $0) } ?? State()
        let counted = state.runtime ?? (state.next ?? state.running ?? state.proven)?.runtime
        // What this native code has counts, however old it is.
        if let counted, counted != runtime { state.newest = 0 }
        state.runtime = runtime
    }

    // MARK: - Starting

    /// The bundle to start with, or `nil` for the one in the app. Called at every start of
    /// JavaScript; `isVisible` tells that a screen waits for it.
    func choose(isVisible: Bool) -> URL? {
        lock.withLock {
            // JavaScript that starts again in the same app did not end it.
            if state.isOnTrial, !wasChosen, let running = state.running {
                state.failed = Array((state.failed + [running.id]).suffix(20))
                state.running = running == state.proven ? nil : state.proven
            }
            wasChosen = true
            if let next = state.next, !state.failed.contains(next.id) {
                state.running = next.bundle == nil ? nil : next
                // It went back on purpose, so nothing earlier returns.
                if next.bundle == nil { state.proven = nil }
            }
            state.next = nil
            // A store release has newer JavaScript, or other native code.
            for part in [\State.running, \State.proven] {
                if let kept = state[keyPath: part],
                    kept.runtime != runtime || kept.isOlderThanApp || bundle(of: kept) == nil
                {
                    state[keyPath: part] = nil
                }
            }
            state.isOnTrial = isVisible && state.running != state.proven && state.running != nil
            save()
            removeOthers()
            return state.running.flatMap(bundle(of:))
        }
    }

    /// The running update passed its trial, or the user left the app before the trial ended.
    func endTrial(passed: Bool) {
        lock.withLock {
            guard state.isOnTrial else { return }
            state.isOnTrial = false
            if passed { state.proven = state.running }
            save()
        }
    }

    var isOnTrial: Bool { lock.withLock { state.isOnTrial } }

    // MARK: - What is there

    /// Whether this start could run updates. A debug build gets its JavaScript from Metro.
    var canRun: Bool { lock.withLock { wasChosen } }
    var running: Manifest? { lock.withLock { wasChosen ? state.running : nil } }
    var failedID: String? { lock.withLock { state.failed.last } }
    var channel: String? { lock.withLock { state.channel } }
    /// How often the channel changed since the app started.
    var turn: Int { lock.withLock { channelChanges } }

    /// Whether `update` should run after what runs now, and whether it already waits to.
    func wants(_ update: Manifest) -> (isWanted: Bool, isDownloaded: Bool) {
        lock.withLock {
            if state.next == update { return (true, true) }
            let isNew = update.created > state.newest && !state.failed.contains(update.id)
            // Nothing to go back from.
            if update.bundle == nil, state.running == nil, state.next == nil {
                return (false, false)
            }
            return (isNew && !update.isOlderThanApp, false)
        }
    }

    func setChannel(_ channel: String?) {
        lock.withLock {
            guard channel != state.channel else { return }
            state.channel = channel
            channelChanges += 1
            // What the new channel has counts, however old it is.
            state.newest = 0
            state.proven = nil
            state.next = state.running.map { running in
                Manifest(
                    id: "", created: 0, platform: running.platform, runtime: running.runtime,
                    channel: running.channel, version: running.version, build: running.build,
                    message: nil, bundle: nil, files: [])
            }
            save()
        }
    }

    // MARK: - Storing

    /// Where the files of an update that is not complete are kept.
    func partial(_ update: Manifest) -> URL {
        directory.appendingPathComponent(update.id + ".partial", isDirectory: true)
    }

    /// The same file in the app or in the running update, which need not be downloaded.
    func copies(of file: Manifest.File) -> [URL] {
        var found = [Bundle.main.bundleURL.appendingPathComponent(file.path)]
        if let running, let own = running.files.first(where: { $0.sha256 == file.sha256 }) {
            found.append(place(of: running).appendingPathComponent(own.path))
        }
        return found
    }

    /// Makes a complete update the next to run, unless the channel changed after `turn`.
    func accept(_ update: Manifest, turn: Int) throws -> Bool {
        try lock.withLock {
            guard turn == channelChanges else { return false }
            if update.bundle != nil {
                // iOS may start the app before the first unlock after a restart of the device.
                for file in update.files {
                    try FileManager.default.setAttributes(
                        [.protectionKey: FileProtectionType.none],
                        ofItemAtPath: partial(update).appendingPathComponent(file.path).path)
                }
                let place = place(of: update)
                try? FileManager.default.removeItem(at: place)
                try FileManager.default.moveItem(at: partial(update), to: place)
            }
            // Parts of updates that a newer one took over from.
            let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
            for name in names where name.hasSuffix(".partial") {
                try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
            }
            state.next = update
            state.newest = update.created
            save()
            return true
        }
    }

    private func place(of update: Manifest) -> URL {
        directory.appendingPathComponent(update.id, isDirectory: true)
    }

    private func bundle(of update: Manifest) -> URL? {
        guard let bundle = update.bundle else { return nil }
        let file = place(of: update).appendingPathComponent(bundle)
        return FileManager.default.fileExists(atPath: file.path) ? file : nil
    }

    private func save() {
        do {
            try FileManager.default.createDirectory(
                at: directory, withIntermediateDirectories: true)
            var kept = directory
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try? kept.setResourceValues(values)
            try JSONEncoder().encode(state)
                .write(
                    to: directory.appendingPathComponent("state.json"),
                    options: [.atomic, .noFileProtection])
        } catch {
            NSLog("Crosstive could not store the state of its updates: %@", "\(error)")
        }
    }

    private func removeOthers() {
        let kept = [state.running, state.proven].compactMap { $0?.id } + ["state.json"]
        let names = (try? FileManager.default.contentsOfDirectory(atPath: directory.path)) ?? []
        for name in names where !kept.contains(name) && !name.hasSuffix(".partial") {
            try? FileManager.default.removeItem(at: directory.appendingPathComponent(name))
        }
    }
}
