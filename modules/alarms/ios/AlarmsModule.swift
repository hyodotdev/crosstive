import CrosstiveRuntime
import Foundation

/// The Swift implementation of the Alarms module. The extension in
/// `ios-extension/` draws the time of a timer.
final class AlarmsModule: AlarmsSpec {
    private let changes = Broadcast<AlarmChange>(waits: true)
    /// The `AlarmBook`, from iOS 26.
    private let book: (any Sendable)?

    init() {
        if #available(iOS 26, *) {
            book = AlarmBook(changes: changes)
        } else {
            book = nil
        }
    }

    func isAvailable() -> Bool { book != nil }

    func permission() async throws(AlarmsError) -> AlarmPermission {
        guard #available(iOS 26, *), let book = book as? AlarmBook else { throw .unavailable }
        return book.permission
    }

    func requestPermission() async throws(AlarmsError) -> AlarmPermission {
        guard #available(iOS 26, *), let book = book as? AlarmBook else { throw .unavailable }
        return try await book.requestPermission()
    }

    func setAlarm(alarm: Alarm, time: ClockTime) async throws(AlarmsError) {
        guard #available(iOS 26, *), let book = book as? AlarmBook else { throw .unavailable }
        guard time.hour < 24, time.minute < 60 else {
            throw .invalidInput(message: "\(time.hour):\(time.minute) is no time of the day.")
        }
        try await book.set(alarm, .clock(time))
    }

    func setAlarmAt(alarm: Alarm, at: Double) async throws(AlarmsError) {
        guard #available(iOS 26, *), let book = book as? AlarmBook else { throw .unavailable }
        let date = Date(timeIntervalSince1970: at / 1000)
        guard date > .now else { throw .invalidInput(message: "The date is over.") }
        try await book.set(alarm, .date(date))
    }

    func setTimer(alarm: Alarm, durationMs: Double) async throws(AlarmsError) {
        guard #available(iOS 26, *), let book = book as? AlarmBook else { throw .unavailable }
        guard durationMs.isFinite, durationMs >= 1000 else {
            throw .invalidInput(message: "A timer runs for 1 second or more.")
        }
        try await book.set(alarm, .timer(durationMs / 1000))
    }

    func pauseTimer(id: String) async throws(AlarmsError) {
        guard #available(iOS 26, *), let book = book as? AlarmBook else { throw .unavailable }
        try book.pause(id)
    }

    func resumeTimer(id: String) async throws(AlarmsError) {
        guard #available(iOS 26, *), let book = book as? AlarmBook else { throw .unavailable }
        try book.resume(id)
    }

    func stop(id: String) async throws(AlarmsError) {
        guard #available(iOS 26, *), let book = book as? AlarmBook else { throw .unavailable }
        try book.stop(id)
    }

    func remove(id: String) async throws(AlarmsError) {
        guard #available(iOS 26, *), let book = book as? AlarmBook else { throw .unavailable }
        try book.remove(id)
    }

    func all() async throws(AlarmsError) -> [SetAlarm] {
        guard #available(iOS 26, *), let book = book as? AlarmBook else { throw .unavailable }
        return try book.all()
    }

    func changed() -> AsyncStream<AlarmChange> { changes.stream() }
}
