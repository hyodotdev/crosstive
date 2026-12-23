import AlarmKit
import CrosstiveRuntime
import CryptoKit
import SwiftUI

/// When an alarm rings.
enum RingTime {
    case clock(ClockTime)
    case date(Date)
    case timer(TimeInterval)
}

/// The app's alarms in AlarmKit, which knows them by a UUID only. What the app
/// calls them is kept here.
@available(iOS 26.0, *)
final class AlarmBook: Sendable {
    /// What AlarmKit does not tell about an alarm.
    private struct Entry: Codable {
        var id: String
        var title: String
        /// When a timer that never stood still rings.
        var ringsAt: Date?
        /// The name of its copy, unless it is the system's.
        var sound: String?
    }

    private let changes: Broadcast<AlarmChange>
    private let lock = NSLock()
    /// The alarms that `set` puts in place of others with their ID.
    nonisolated(unsafe) private var replaced: Set<UUID> = []
    /// The last call that set or removed an alarm.
    nonisolated(unsafe) private var done: [UUID: Int] = [:]
    /// The alarm that is being set, which the next one waits for.
    nonisolated(unsafe) private var setting: Task<Result<Void, AlarmsError>, Never>?

    init(changes: Broadcast<AlarmChange>) {
        self.changes = changes
        forgetEnded()
        AlarmSound.deleteUnused(Set(entries().values.compactMap(\.sound)))
        // The first update may already hold a change, so it needs something to compare with.
        let before = Self.states((try? AlarmManager.shared.alarms) ?? [])
        Task { [weak self] in
            var known = before
            for await alarms in AlarmManager.shared.alarmUpdates {
                guard let self else { return }
                let states = Self.states(alarms)
                report(states, since: known)
                known = states
            }
        }
    }

    var permission: AlarmPermission { Self.permission(AlarmManager.shared.authorizationState) }

    func requestPermission() async throws(AlarmsError) -> AlarmPermission {
        do {
            return Self.permission(try await AlarmManager.shared.requestAuthorization())
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    func set(_ alarm: Alarm, _ time: RingTime) async throws(AlarmsError) {
        guard !alarm.id.isEmpty else { throw .invalidInput(message: "The id is empty.") }
        guard !alarm.title.isEmpty else { throw .invalidInput(message: "The title is empty.") }
        guard permission == .granted else { throw .notAllowed }
        let call = CallOrder.current
        let tint = try Self.color(alarm.color)
        let sound = try await AlarmSound.file(alarm.soundUri)
        let configuration = Self.configuration(alarm, time, tint, sound)
        var ringsAt: Date?
        if case .timer(let seconds) = time { ringsAt = .now + seconds }
        let entry = Entry(id: alarm.id, title: alarm.title, ringsAt: ringsAt, sound: sound)
        let task = lock.withLock {
            let task = Task { [setting] () -> Result<Void, AlarmsError> in
                _ = await setting?.value
                do throws(AlarmsError) {
                    return .success(try await self.schedule(entry, configuration, call))
                } catch {
                    return .failure(error)
                }
            }
            setting = task
            return task
        }
        try await task.value.get()
    }

    private func schedule(
        _ entry: Entry, _ configuration: AlarmManager.AlarmConfiguration<CrosstiveAlarm>,
        _ call: Int
    ) async throws(AlarmsError) {
        let uuid = Self.uuid(entry.id)
        // A later call was done while the sound of this one was copied.
        guard lock.withLock({ call >= done[uuid] ?? 0 }) else { return }
        // AlarmKit refuses a second alarm with the same ID.
        lock.withLock { _ = replaced.insert(uuid) }
        defer { lock.withLock { _ = replaced.remove(uuid) } }
        let isReplaced = (try? AlarmManager.shared.cancel(id: uuid)) != nil
        edit { $0[uuid.uuidString] = entry }
        do {
            _ = try await AlarmManager.shared.schedule(id: uuid, configuration: configuration)
        } catch {
            edit { $0[uuid.uuidString] = nil }
            if isReplaced { changes.send(AlarmChange(id: entry.id, state: nil)) }
            if case AlarmManager.AlarmError.maximumLimitReached = error { throw .tooMany }
            throw .failed(message: error.localizedDescription)
        }
        let isRemoved = lock.withLock {
            let isRemoved = call < done[uuid] ?? 0
            if !isRemoved { done[uuid] = call }
            return isRemoved
        }
        // `remove` found nothing while AlarmKit was setting it.
        if isRemoved { try? AlarmManager.shared.cancel(id: uuid) }
    }

    func pause(_ id: String) throws(AlarmsError) {
        try change(id, from: [.countdown]) { try AlarmManager.shared.pause(id: $0) }
        edit { $0[Self.uuid(id).uuidString]?.ringsAt = nil }
    }

    func resume(_ id: String) throws(AlarmsError) {
        try change(id, from: [.paused]) { try AlarmManager.shared.resume(id: $0) }
    }

    func stop(_ id: String) throws(AlarmsError) {
        try change(id, from: [.alerting]) { try AlarmManager.shared.stop(id: $0) }
    }

    func remove(_ id: String) throws(AlarmsError) {
        let uuid = Self.uuid(id)
        lock.withLock { done[uuid] = CallOrder.current }
        guard try alarms().contains(where: { $0.id == uuid }) else { return }
        do {
            try AlarmManager.shared.cancel(id: uuid)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    func all() throws(AlarmsError) -> [SetAlarm] {
        let entries = entries()
        return try alarms().compactMap { alarm in
            guard let entry = entries[alarm.id.uuidString] else { return nil }
            return SetAlarm(
                id: entry.id, title: entry.title, state: Self.state(alarm.state),
                ringsAtMs: Self.next(alarm, entry.ringsAt).map { $0.timeIntervalSince1970 * 1000 })
        }
    }

    private func change(
        _ id: String, from states: [AlarmKit.Alarm.State], _ act: (UUID) throws -> Void
    ) throws(AlarmsError) {
        let uuid = Self.uuid(id)
        guard let alarm = try alarms().first(where: { $0.id == uuid }),
            states.contains(alarm.state)
        else { throw .noSuchAlarm }
        do {
            try act(uuid)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    private func alarms() throws(AlarmsError) -> [AlarmKit.Alarm] {
        do {
            return try AlarmManager.shared.alarms
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    private static func states(_ alarms: [AlarmKit.Alarm]) -> [UUID: AlarmKit.Alarm.State] {
        Dictionary(alarms.map { ($0.id, $0.state) }) { $1 }
    }

    private func report(
        _ states: [UUID: AlarmKit.Alarm.State], since known: [UUID: AlarmKit.Alarm.State]
    ) {
        let entries = entries()
        for (uuid, state) in states where known[uuid] != state {
            guard let entry = entries[uuid.uuidString] else { continue }
            // It may stand still from the Lock Screen too.
            if state == .paused { edit { $0[uuid.uuidString]?.ringsAt = nil } }
            changes.send(AlarmChange(id: entry.id, state: Self.state(state)))
        }
        let there = Set(((try? AlarmManager.shared.alarms) ?? []).map(\.id))
            .union(lock.withLock { replaced })
        for uuid in known.keys where states[uuid] == nil && !there.contains(uuid) {
            guard let entry = entries[uuid.uuidString] else { continue }
            changes.send(AlarmChange(id: entry.id, state: nil))
        }
    }

    /// Alarms can end while the app is closed.
    private func forgetEnded() {
        guard let alarms = try? AlarmManager.shared.alarms else { return }
        let states = Dictionary(alarms.map { ($0.id.uuidString, $0.state) }) { $1 }
        edit { entries in
            entries = entries.filter { states[$0.key] != nil }
            for uuid in entries.keys where states[uuid] == .paused { entries[uuid]?.ringsAt = nil }
        }
    }

    private func entries() -> [String: Entry] {
        lock.withLock { Self.read() }
    }

    private func edit(_ change: (inout [String: Entry]) -> Void) {
        lock.withLock {
            var entries = Self.read()
            change(&entries)
            guard let file = try? Self.file(), let data = try? JSONEncoder().encode(entries)
            else { return }
            try? data.write(to: file, options: [.atomic, .noFileProtection])
        }
    }

    private static func read() -> [String: Entry] {
        (try? Data(contentsOf: file()))
            .flatMap { try? JSONDecoder().decode([String: Entry].self, from: $0) } ?? [:]
    }

    /// Without protection: a push can start the app after a restart before the first unlock,
    /// when `UserDefaults` is empty.
    private static func file() throws -> URL {
        try FileManager.default.url(
            for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil,
            create: true
        ).appendingPathComponent("crosstive-alarms.json")
    }
}

@available(iOS 26.0, *)
extension AlarmBook {
    /// Always the same for a name, so an alarm is found after a restart.
    private static func uuid(_ id: String) -> UUID {
        let bytes = Array(SHA256.hash(data: Data(id.utf8)))
        return UUID(
            uuid: (
                bytes[0], bytes[1], bytes[2], bytes[3], bytes[4], bytes[5], bytes[6], bytes[7],
                bytes[8], bytes[9], bytes[10], bytes[11], bytes[12], bytes[13], bytes[14], bytes[15]
            ))
    }

    private static func configuration(
        _ alarm: Alarm, _ time: RingTime, _ tint: Color, _ sound: String?
    ) -> AlarmManager.AlarmConfiguration<CrosstiveAlarm> {
        let title = LocalizedStringResource(stringLiteral: alarm.title)
        func button(_ text: String?, _ english: String, _ symbol: String) -> AlarmButton {
            AlarmButton(
                text: LocalizedStringResource(stringLiteral: text ?? english), textColor: .white,
                systemImageName: symbol)
        }
        let snooze = alarm.snoozeMinutes.flatMap { $0 > 0 ? TimeInterval($0) * 60 : nil }
        let snoozeButton = snooze.map { _ in button(alarm.labels?.snooze, "Snooze", "zzz") }
        let alert =
            if #available(iOS 26.1, *) {
                AlarmPresentation.Alert(
                    title: title, secondaryButton: snoozeButton,
                    secondaryButtonBehavior: snooze.map { _ in .countdown })
            } else {
                AlarmPresentation.Alert(
                    title: title, stopButton: button(alarm.labels?.stop, "Stop", "stop.fill"),
                    secondaryButton: snoozeButton,
                    secondaryButtonBehavior: snooze.map { _ in .countdown })
            }
        var schedule: AlarmKit.Alarm.Schedule?
        var duration: TimeInterval?
        switch time {
        case .date(let date): schedule = .fixed(date)
        case .timer(let seconds): duration = seconds
        case .clock(let time):
            let days = (time.weekdays ?? []).map(weekday)
            schedule = .relative(
                .init(
                    time: .init(hour: Int(time.hour), minute: Int(time.minute)),
                    repeats: days.isEmpty ? .never : .weekly(days)))
        }
        let paused = alarm.labels?.paused ?? "Paused"
        let presentation =
            if duration == nil && snooze == nil {
                AlarmPresentation(alert: alert)
            } else {
                AlarmPresentation(
                    alert: alert,
                    countdown: .init(
                        title: title,
                        pauseButton: button(alarm.labels?.pause, "Pause", "pause.fill")),
                    paused: .init(
                        title: LocalizedStringResource(stringLiteral: paused),
                        resumeButton: button(alarm.labels?.resume, "Resume", "play.fill")))
            }
        return AlarmManager.AlarmConfiguration(
            countdownDuration: duration == nil && snooze == nil
                ? nil : .init(preAlert: duration, postAlert: snooze),
            schedule: schedule,
            attributes: AlarmAttributes(
                presentation: presentation, metadata: CrosstiveAlarm(paused: paused),
                tintColor: tint),
            sound: sound.map { .named($0) } ?? .default)
    }

    private static func color(_ hex: String?) throws(AlarmsError) -> Color {
        guard let hex else { return .blue }
        guard hex.count == 7, let color = UIColor(hex: hex) else {
            throw .invalidInput(message: "`\(hex)` is no color such as #0A7A4B.")
        }
        return Color(uiColor: color)
    }

    private static func permission(_ state: AlarmManager.AuthorizationState) -> AlarmPermission {
        switch state {
        case .authorized: .granted
        case .denied: .denied
        default: .notAsked
        }
    }

    private static func state(_ state: AlarmKit.Alarm.State) -> AlarmState {
        switch state {
        case .countdown: .countingDown
        case .paused: .paused
        case .alerting: .ringing
        default: .scheduled
        }
    }

    private static func next(_ alarm: AlarmKit.Alarm, _ ringsAt: Date?) -> Date? {
        switch alarm.state {
        case .countdown: return ringsAt.flatMap { $0 > .now ? $0 : nil }
        case .scheduled: break
        default: return nil
        }
        switch alarm.schedule {
        case .fixed(let date): return date
        case .relative(let relative):
            func next(_ weekday: Int?) -> Date? {
                Calendar.current.nextDate(
                    after: .now,
                    matching: DateComponents(
                        hour: relative.time.hour, minute: relative.time.minute, weekday: weekday),
                    matchingPolicy: .nextTime)
            }
            guard case .weekly(let days) = relative.repeats else { return next(nil) }
            return days.compactMap { next(number($0)) }.min()
        default: return nil
        }
    }

    private static func weekday(_ day: Weekday) -> Locale.Weekday {
        switch day {
        case .monday: .monday
        case .tuesday: .tuesday
        case .wednesday: .wednesday
        case .thursday: .thursday
        case .friday: .friday
        case .saturday: .saturday
        case .sunday: .sunday
        }
    }

    /// The one that `DateComponents` counts with, from 1 for Sunday.
    private static func number(_ day: Locale.Weekday) -> Int {
        switch day {
        case .sunday: 1
        case .monday: 2
        case .tuesday: 3
        case .wednesday: 4
        case .thursday: 5
        case .friday: 6
        default: 7
        }
    }
}
