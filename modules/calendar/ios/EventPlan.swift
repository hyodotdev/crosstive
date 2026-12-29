import Foundation

/// What `EventDetails` asks for, checked, and completed from the event it changes. The rules are
/// the same as in `android/EventPlan.kt`.
struct EventPlan {
    enum Times: Equatable {
        case moments(start: Date, end: Date)
        case days(first: Day, last: Day)
    }

    /// What an event has before an update.
    struct Kept {
        let times: Times
        /// When its series ends, if at a moment.
        let until: Date?
    }

    let times: Times
    /// The zone to write the event in, or `nil` when it keeps its own or lasts all day.
    let zone: TimeZone?
    /// Whether the times or the zone are to be written.
    let changesTimes: Bool
    /// Minutes before the start, each once, the nearest first, or `nil` to keep them.
    let reminders: [UInt32]?

    /// `device` is the zone a new event without its own is in. `kept` is the event an update
    /// changes; a new event has none.
    init(_ event: EventDetails, device: TimeZone, kept: Kept? = nil) throws(CalendarError) {
        try Self.check(event)
        times = try Self.times(event, kept?.times)
        let isMoved =
            event.startsAt != nil || event.endsAt != nil || event.firstDay != nil
            || event.lastDay != nil
        changesTimes = kept == nil || isMoved || event.timeZone != nil
        let start: Date
        switch times {
        case .moments(let first, _):
            start = first
            let named = event.timeZone.flatMap(TimeZone.init(identifier:))
            if case .moments? = kept?.times { zone = named } else { zone = named ?? device }
        case .days(let first, _):
            start = first.start(in: device)
            zone = nil
        }
        reminders = event.reminderMinutes.map { Set($0).sorted() }
        // A series that keeps its end must not move past it.
        var until = isMoved && event.repeats == nil ? kept?.until : nil
        if let given = event.repeats?.until { until = try Self.moment(given, "repeats.until") }
        if let until, until < start {
            throw .invalidInput(message: "`repeats.until` is before the start.")
        }
    }

    /// Whether an update with `event` writes anything.
    func changes(_ event: EventDetails) -> Bool {
        changesTimes || reminders != nil || event.repeats != nil || event.title != nil
            || event.location != nil || event.notes != nil || event.urlIOS != nil
    }

    /// The time `options` names, or `nil` for every time.
    static func at(_ options: OccurrenceOptions) throws(CalendarError) -> Date? {
        guard options.at != nil else {
            guard options.following != true else {
                throw .invalidInput(message: "`following` needs `at`.")
            }
            return nil
        }
        return try moment(options.at, "at")
    }

    /// Checks a new calendar and returns its color as `0xRRGGBB`, if it has one.
    static func color(_ calendar: NewCalendar) throws(CalendarError) -> UInt32? {
        guard !calendar.title.allSatisfy(\.isWhitespace) else {
            throw .invalidInput(message: "`title` is empty.")
        }
        guard let text = calendar.color else { return nil }
        guard text.range(of: "\\A#[0-9A-Fa-f]{6}\\z", options: .regularExpression) != nil else {
            throw .invalidInput(message: "`color` is not a color as #3478F6: \(text)")
        }
        return UInt32(text.dropFirst(), radix: 16)
    }

    /// Refuses what is wrong whatever the event has now, so an update can ask before it reads it.
    static func check(_ event: EventDetails, _ options: OccurrenceOptions) throws(CalendarError) {
        try check(event)
        guard try at(options) != nil else { return }
        guard event.calendarId == nil else {
            throw .invalidInput(message: "`calendarId` moves every time: leave out `at`.")
        }
        guard event.repeats == nil || options.following == true else {
            throw .invalidInput(message: "`repeats` needs `following`, or no `at`.")
        }
    }

    private static func check(_ event: EventDetails) throws(CalendarError) {
        if let name = event.timeZone {
            guard isZoneName(name), TimeZone(identifier: name) != nil else {
                throw .invalidInput(message: "`timeZone` is not a time zone: \(name)")
            }
        }
        if event.firstDay != nil || event.lastDay != nil {
            guard event.startsAt == nil, event.endsAt == nil else {
                throw .invalidInput(
                    message: "An event has `startsAt` and `endsAt`, or `firstDay` and `lastDay`.")
            }
        }
        if event.startsAt != nil { _ = try moment(event.startsAt, "startsAt") }
        if event.endsAt != nil { _ = try moment(event.endsAt, "endsAt") }
        if event.firstDay != nil { _ = try day(event.firstDay, "firstDay") }
        if event.lastDay != nil { _ = try day(event.lastDay, "lastDay") }
        if let repeats = event.repeats { try check(repeats) }
    }

    /// The times `event` gives, with one it leaves out from `kept`.
    private static func times(_ event: EventDetails, _ kept: Times?) throws(CalendarError) -> Times
    {
        let hasMoments = event.startsAt != nil || event.endsAt != nil
        let hasDays = event.firstDay != nil || event.lastDay != nil
        if let kept, !hasMoments, !hasDays { return kept }
        if hasDays {
            var old: (first: Day, last: Day)?
            if case .days(let first, let last)? = kept { old = (first, last) }
            let first = try day(event.firstDay, "firstDay", kept: old?.first)
            let last = try day(event.lastDay, "lastDay", kept: old?.last)
            guard first <= last else {
                throw .invalidInput(message: "`lastDay` is before `firstDay`.")
            }
            return .days(first: first, last: last)
        }
        var old: (start: Date, end: Date)?
        if case .moments(let start, let end)? = kept { old = (start, end) }
        let start = try moment(event.startsAt, "startsAt", kept: old?.start)
        let end = try moment(event.endsAt, "endsAt", kept: old?.end)
        guard start <= end else {
            throw .invalidInput(message: "`endsAt` is before `startsAt`.")
        }
        return .moments(start: start, end: end)
    }

    private static func check(_ repeats: RecurrenceDetails) throws(CalendarError) {
        let counts = 1...UInt32(Int32.max)
        guard counts.contains(repeats.interval ?? 1) else {
            throw .invalidInput(message: "`repeats.interval` is not a count from 1.")
        }
        guard counts.contains(repeats.count ?? 1) else {
            throw .invalidInput(message: "`repeats.count` is not a count from 1.")
        }
        guard repeats.until != nil else { return }
        guard repeats.count == nil else {
            throw .invalidInput(message: "`repeats` has `count` or `until`, not both.")
        }
        _ = try moment(repeats.until, "repeats.until")
    }

    /// Checks what `events` is asked for.
    static func range(_ query: EventQuery) throws(CalendarError) -> ClosedRange<Date> {
        let from = try moment(query.from, "from")
        let to = try moment(query.to, "to")
        guard from <= to else { throw .invalidInput(message: "`to` is before `from`.") }
        // Four years with their leap day.
        guard to.timeIntervalSince(from) <= 1461 * 86_400 else {
            throw .invalidInput(message: "`from` and `to` are more than four years apart.")
        }
        return from...to
    }

    /// Whether an event is on at some moment of `range`. One that ends as the range starts is not.
    static func touches(start: Date, end: Date, _ range: ClosedRange<Date>) -> Bool {
        start <= range.upperBound && (end > range.lowerBound || start >= range.lowerBound)
    }

    private static func moment(
        _ value: Double?, _ field: String, kept: Date? = nil
    ) throws(CalendarError) -> Date {
        guard let value else {
            guard let kept else { throw .invalidInput(message: "`\(field)` is missing.") }
            return kept
        }
        // The years 1 to 9999.
        guard value >= -62_135_596_800_000, value <= 253_402_300_799_999 else {
            throw .invalidInput(message: "`\(field)` is not a moment in milliseconds.")
        }
        return Date(timeIntervalSince1970: value.rounded(.down) / 1000)
    }

    private static func day(
        _ text: String?, _ field: String, kept: Day? = nil
    ) throws(CalendarError) -> Day {
        guard let text else {
            guard let kept else { throw .invalidInput(message: "`\(field)` is missing.") }
            return kept
        }
        guard let day = Day(text) else {
            throw .invalidInput(message: "`\(field)` is not a day as 2026-12-22: \(text)")
        }
        return day
    }

    /// Leaves out offsets such as `GMT+9`, which the platforms read differently.
    private static func isZoneName(_ name: String) -> Bool {
        name.range(
            of: "\\A[A-Za-z_]+(/[A-Za-z0-9_+-]+)*\\z", options: .regularExpression) != nil
    }
}

/// A day of the Gregorian calendar, in no time zone.
struct Day: Comparable {
    let year: Int
    let month: Int
    let day: Int

    /// Reads `2026-12-22`, or returns `nil` for a day that does not exist.
    init?(_ text: String) {
        let bytes = Array(text.utf8)
        guard bytes.count == 10, bytes[4] == UInt8(ascii: "-"), bytes[7] == UInt8(ascii: "-"),
            let year = Self.number(bytes[0..<4]), let month = Self.number(bytes[5..<7]),
            let day = Self.number(bytes[8..<10])
        else { return nil }
        // The Gregorian calendar starts in 1582, and platforms count earlier days differently.
        guard year >= 1583, (1...12).contains(month) else { return nil }
        let isLeap = year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
        let days = [31, isLeap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
        guard (1...days[month - 1]).contains(day) else { return nil }
        self.init(year: year, month: month, day: day)
    }

    private init(year: Int, month: Int, day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    /// The day a moment is on in `zone`.
    init(of moment: Date, in zone: TimeZone) {
        let parts = Self.calendar(zone).dateComponents([.year, .month, .day], from: moment)
        self.init(year: parts.year ?? 1970, month: parts.month ?? 1, day: parts.day ?? 1)
    }

    var text: String { String(format: "%04d-%02d-%02d", year, month, day) }

    /// The first moment of the day in `zone`. Where the clocks change at midnight that is not 0:00.
    func start(in zone: TimeZone) -> Date { Self.calendar(zone).startOfDay(for: noon(in: zone)) }

    /// The first moment after the day in `zone`.
    func end(in zone: TimeZone) -> Date {
        // A day has 23 to 25 hours, so a day later than noon is on the next one.
        Self.calendar(zone).startOfDay(for: noon(in: zone).addingTimeInterval(86_400))
    }

    private func noon(in zone: TimeZone) -> Date {
        let parts = DateComponents(year: year, month: month, day: day, hour: 12)
        // Every zone has a noon on every day it has.
        return Self.calendar(zone).date(from: parts) ?? .distantPast
    }

    private static func calendar(_ zone: TimeZone) -> Foundation.Calendar {
        var calendar = Foundation.Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        return calendar
    }

    private static func number(_ digits: ArraySlice<UInt8>) -> Int? {
        var value = 0
        for digit in digits {
            guard (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(digit) else { return nil }
            value = value * 10 + Int(digit - UInt8(ascii: "0"))
        }
        return value
    }

    static func < (left: Day, right: Day) -> Bool {
        (left.year, left.month, left.day) < (right.year, right.month, right.day)
    }
}
