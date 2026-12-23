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
    }

    private static let key = "crosstive.alarms"
    private let changes: Broadcast<AlarmChange>
    private let lock = NSLock()

    init(changes: Broadcast<AlarmChange>) {
        self.changes = changes
        forgetEnded()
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
        let tint = try Self.color(alarm.color)
        let sound = try await AlarmSound.file(alarm.soundUri)
        let configuration = Self.configuration(alarm, time, tint, sound)
        let uuid = Self.uuid(alarm.id)
        // AlarmKit refuses a second alarm with the same ID.
        try? AlarmManager.shared.cancel(id: uuid)
        var ringsAt: Date?
        if case .timer(let seconds) = time { ringsAt = .now + seconds }
        edit { $0[uuid.uuidString] = Entry(id: alarm.id, title: alarm.title, ringsAt: ringsAt) }
        do {
            _ = try await AlarmManager.shared.schedule(id: uuid, configuration: configuration)
        } catch AlarmManager.AlarmError.maximumLimitReached {
            throw .tooMany
        } catch {
            throw .failed(message: error.localizedDescription)
        }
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
            changes.send(AlarmChange(id: entry.id, state: Self.state(state)))
        }
        for uuid in known.keys where states[uuid] == nil {
            guard let entry = entries[uuid.uuidString] else { continue }
            changes.send(AlarmChange(id: entry.id, state: nil))
        }
    }

    /// Alarms can end while the app is closed.
    private func forgetEnded() {
        guard let alarms = try? AlarmManager.shared.alarms else { return }
        let uuids = Set(alarms.map(\.id.uuidString))
        edit { $0 = $0.filter { uuids.contains($0.key) } }
    }

    private func entries() -> [String: Entry] {
        lock.withLock { Self.read() }
    }

    private func edit(_ change: (inout [String: Entry]) -> Void) {
        lock.withLock {
            var entries = Self.read()
            change(&entries)
            UserDefaults.standard.set(try? JSONEncoder().encode(entries), forKey: Self.key)
        }
    }

    private static func read() -> [String: Entry] {
        UserDefaults.standard.data(forKey: key)
            .flatMap { try? JSONDecoder().decode([String: Entry].self, from: $0) } ?? [:]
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
        let snooze = alarm.snoozeMinutes.map { TimeInterval($0) * 60 }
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
        guard let color = UIColor(hex: hex) else {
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
