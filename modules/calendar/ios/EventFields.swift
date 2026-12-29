import CoreGraphics
import EventKit
import Foundation

/// EventKit's objects as the module's records, and back.
enum EventFields {
    static func read(_ calendar: EKCalendar) -> DeviceCalendar {
        let source = calendar.source
        let isAccount = source.map { $0.sourceType != .local && $0.sourceType != .birthdays }
        return DeviceCalendar(
            id: calendar.calendarIdentifier,
            title: calendar.title,
            account: isAccount == true ? source?.title : nil,
            color: hex(calendar.cgColor),
            writable: calendar.allowsContentModifications
        )
    }

    /// The times of an event, or `nil` when it has none.
    static func times(of event: EKEvent) -> EventPlan.Times? {
        guard let start = event.startDate, let end = event.endDate else { return nil }
        guard event.isAllDay else { return .moments(start: start, end: end) }
        // The end is the last second of the last day, or midnight after it.
        let last = max(start, end.addingTimeInterval(-1))
        return .days(first: Day(of: start, in: .current), last: Day(of: last, in: .current))
    }

    /// One time an event happens, or `nil` for an event without its times. `series` is the first
    /// time of a repeating one.
    static func read(_ event: EKEvent, series: EKEvent) -> CalendarEvent? {
        guard let start = event.startDate, let end = event.endDate,
            let times = Self.times(of: event)
        else { return nil }
        let zone = TimeZone.current
        var days: (first: Day, last: Day)?
        if case .days(let first, let last) = times { days = (first, last) }
        let seriesStart = series.startDate ?? start
        let seriesDay = series.isAllDay ? Day(of: seriesStart, in: zone) : nil
        return CalendarEvent(
            id: id(of: event),
            calendarId: event.calendar?.calendarIdentifier ?? "",
            title: event.title ?? "",
            startsAt: milliseconds(days?.first.start(in: zone) ?? start),
            endsAt: milliseconds(days?.last.end(in: zone) ?? end),
            firstDay: days?.first.text,
            lastDay: days?.last.text,
            location: filled(event.location),
            notes: filled(event.notes),
            urlIOS: event.url?.absoluteString,
            reminderMinutes: Set((event.alarms ?? []).compactMap { minutes($0, before: start) })
                .sorted(),
            timeZone: event.isAllDay ? nil : event.timeZone?.identifier,
            recurring: isRecurring(event),
            repeats: repeats(of: series),
            seriesStartsAt: milliseconds(seriesDay?.start(in: zone) ?? seriesStart),
            seriesFirstDay: seriesDay?.text
        )
    }

    static func isRecurring(_ event: EKEvent) -> Bool {
        event.hasRecurrenceRules || event.isDetached
    }

    /// The same for every time the event happens. One the user changed alone has a suffix.
    static func id(of event: EKEvent) -> String {
        let id: String = event.eventIdentifier ?? event.calendarItemIdentifier
        guard let suffix = id.range(of: "/RID=") else { return id }
        return String(id[..<suffix.lowerBound])
    }

    /// Writes the fields that `details` has, but not the calendar. An empty one clears the field.
    static func write(
        _ details: EventDetails, _ plan: EventPlan, _ link: URL?, to event: EKEvent
    ) {
        if let title = details.title { event.title = title }
        if plan.changesTimes { write(plan, to: event) }
        if let location = details.location { event.location = filled(location) }
        if let notes = details.notes { event.notes = filled(notes) }
        if details.urlIOS != nil { event.url = link }
        if let reminders = plan.reminders {
            let start = event.startDate ?? .distantPast
            // What `events` does not show, such as an alarm at a place, stays.
            let others = (event.alarms ?? []).filter { minutes($0, before: start) == nil }
            event.alarms = others + reminders.map { EKAlarm(relativeOffset: -Double($0) * 60) }
        }
        if let repeats = details.repeats {
            event.recurrenceRules = repeats.count == 1 ? nil : [rule(repeats)]
        }
    }

    private static func write(_ plan: EventPlan, to event: EKEvent) {
        switch plan.times {
        case .moments(let start, let end):
            event.isAllDay = false
            if let zone = plan.zone { event.timeZone = zone }
            event.startDate = start
            event.endDate = end
        case .days(let first, let last):
            event.isAllDay = true
            event.timeZone = nil
            event.startDate = first.start(in: .current)
            event.endDate = last.end(in: .current).addingTimeInterval(-1)
        }
    }

    static func link(_ text: String?) throws(CalendarError) -> URL? {
        guard let text = filled(text) else { return nil }
        guard let url = URL(string: text) else {
            throw .invalidInput(message: "`urlIOS` is not a link: \(text)")
        }
        return url
    }

    /// The day an event starts on in its own zone.
    static func day(of event: EKEvent) -> Day? {
        event.startDate.map { Day(of: $0, in: event.timeZone ?? .current) }
    }

    /// A new series for the times from `event` on, or `nil` when a copy would lose something.
    /// EventKit's own split keeps both parts tied: moving or deleting the first one reaches the
    /// second, and a time changed alone is there twice.
    static func copy(
        _ event: EKEvent, of series: EKEvent, in store: EKEventStore,
        repeating repeats: RecurrenceDetails?
    ) -> EKEvent? {
        // Only a server can write guests.
        guard !event.hasAttendees, !series.hasAttendees else { return nil }
        let copy = EKEvent(eventStore: store)
        if repeats == nil {
            if let rule = rule(of: series, from: event) {
                copy.recurrenceRules = [rule]
            } else if let rules = series.recurrenceRules,
                rules.allSatisfy({ $0.recurrenceEnd?.occurrenceCount ?? 0 == 0 })
            {
                copy.recurrenceRules = rules.compactMap { $0.copy() as? EKRecurrenceRule }
            } else {
                return nil
            }
        }
        // A time changed alone has fields and a start that the later ones do not share.
        let source = event.isDetached ? series : event
        var calendar = Foundation.Calendar(identifier: .gregorian)
        calendar.timeZone = source.timeZone ?? .current
        // Moved by whole days, so the end keeps its hour when the clocks change.
        guard let start = event.isDetached ? event.occurrenceDate : event.startDate,
            let first = source.startDate, let last = source.endDate,
            let firstDay = calendar.ordinality(of: .day, in: .era, for: first),
            let day = calendar.ordinality(of: .day, in: .era, for: start),
            let end = calendar.date(byAdding: .day, value: day - firstDay, to: last)
        else { return nil }
        copy.calendar = source.calendar
        copy.title = source.title
        copy.location = source.location
        if let place = source.structuredLocation { copy.structuredLocation = place }
        copy.notes = source.notes
        copy.url = source.url
        copy.availability = source.availability
        copy.isAllDay = source.isAllDay
        copy.timeZone = source.timeZone
        copy.startDate = start
        copy.endDate = end
        copy.alarms = source.alarms?.compactMap { $0.copy() as? EKAlarm }
        return copy
    }

    /// Whether the rule of a series names the day it happens on.
    static func namesDay(_ series: EKEvent) -> Bool {
        guard let rule = series.recurrenceRules?.first else { return false }
        return [rule.daysOfTheMonth, rule.monthsOfTheYear].contains { $0?.isEmpty == false }
            || rule.daysOfTheWeek?.isEmpty == false
    }

    /// The rule for `event` and the later times of its series, or `nil` for one that `Recurrence`
    /// cannot hold.
    static func rule(of series: EKEvent, from event: EKEvent) -> EKRecurrenceRule? {
        guard let repeats = repeats(of: series) else { return nil }
        let count = repeats.count.map { max(1, $0 - min($0, times(of: series, repeats, event))) }
        return Self.rule(
            RecurrenceDetails(
                every: repeats.every, interval: repeats.interval, count: count,
                until: repeats.until))
    }

    /// How many times a series has before `event`, with those changed or deleted alone.
    private static func times(of series: EKEvent, _ repeats: Recurrence, _ event: EKEvent) -> UInt32
    {
        guard let start = series.startDate, let end = event.occurrenceDate else { return 0 }
        var calendar = Foundation.Calendar(identifier: .gregorian)
        calendar.timeZone = series.timeZone ?? .current
        let unit: Foundation.Calendar.Component =
            switch repeats.every {
            case .day: .day
            case .week: .weekOfYear
            case .month: .month
            case .year: .year
            }
        let step = Int(repeats.interval ?? 1)
        var count: UInt32 = 0
        var passed = 0
        while let next = calendar.date(byAdding: unit, value: passed, to: start), next < end {
            // A month without the day is left out; the calendar gives its last day.
            let isSameDay =
                unit == .day || unit == .weekOfYear
                || calendar.component(.day, from: next) == calendar.component(.day, from: start)
            if isSameDay { count += 1 }
            passed += step
        }
        return count
    }

    static func color(_ value: UInt32) -> CGColor {
        let parts = [16, 8, 0].map { CGFloat((value >> $0) & 0xFF) / 255 }
        return CGColor(srgbRed: parts[0], green: parts[1], blue: parts[2], alpha: 1)
    }

    /// `EventPlan` has checked the numbers; EventKit stops the app on a zero.
    private static func rule(_ repeats: RecurrenceDetails) -> EKRecurrenceRule {
        let frequency: EKRecurrenceFrequency =
            switch repeats.every {
            case .day: .daily
            case .week: .weekly
            case .month: .monthly
            case .year: .yearly
            }
        let end =
            repeats.count.map { EKRecurrenceEnd(occurrenceCount: Int($0)) }
            ?? repeats.until.map {
                EKRecurrenceEnd(end: Date(timeIntervalSince1970: $0 / 1000))
            }
        return EKRecurrenceRule(
            recurrenceWith: frequency, interval: Int(repeats.interval ?? 1), end: end)
    }

    /// The rule of a series, or `nil` for one that `Recurrence` cannot hold, such as the first
    /// Monday of a month.
    private static func repeats(of series: EKEvent) -> Recurrence? {
        guard let rules = series.recurrenceRules, rules.count == 1, let rule = rules.first,
            let start = series.startDate
        else { return nil }
        let unit: RecurrenceUnit
        switch rule.frequency {
        case .daily: unit = .day
        case .weekly: unit = .week
        case .monthly: unit = .month
        case .yearly: unit = .year
        @unknown default: return nil
        }
        var calendar = Foundation.Calendar(identifier: .gregorian)
        calendar.timeZone = series.timeZone ?? .current
        let parts = calendar.dateComponents([.month, .day, .weekday], from: start)
        let weekdays = rule.daysOfTheWeek ?? []
        let days = rule.daysOfTheMonth ?? []
        let months = rule.monthsOfTheYear ?? []
        // A rule may name the day of its start again.
        let isOnWeekday = weekdays.allSatisfy {
            unit == .week && $0.weekNumber == 0 && $0.dayOfTheWeek.rawValue == parts.weekday
        }
        let isOnDay = days.allSatisfy {
            (unit == .month || (unit == .year && !months.isEmpty)) && $0.intValue == parts.day
        }
        let isInMonth = months.allSatisfy { unit == .year && $0.intValue == parts.month }
        let others = [rule.weeksOfTheYear, rule.daysOfTheYear, rule.setPositions]
        guard isOnWeekday, isOnDay, isInMonth, others.allSatisfy({ ($0 ?? []).isEmpty }) else {
            return nil
        }
        let end = rule.recurrenceEnd
        let count = end.flatMap {
            $0.occurrenceCount > 0 ? UInt32(exactly: $0.occurrenceCount) : nil
        }
        return Recurrence(
            every: unit, interval: UInt32(exactly: rule.interval), count: count,
            until: end?.endDate.map(milliseconds))
    }

    /// The minutes of a reminder. An alarm at a place, or after the start, is none.
    private static func minutes(_ alarm: EKAlarm, before start: Date) -> UInt32? {
        guard alarm.structuredLocation == nil else { return nil }
        let offset = alarm.absoluteDate?.timeIntervalSince(start) ?? alarm.relativeOffset
        return offset <= 0 ? UInt32(exactly: (-offset / 60).rounded()) : nil
    }

    private static func milliseconds(_ date: Date) -> Double {
        (date.timeIntervalSince1970 * 1000).rounded()
    }

    private static func hex(_ color: CGColor?) -> String {
        guard let space = CGColorSpace(name: CGColorSpace.sRGB),
            let parts = color?.converted(to: space, intent: .defaultIntent, options: nil)?
                .components, parts.count >= 3
        else { return "#808080" }
        let bytes = parts.prefix(3).map { Int((min(max($0, 0), 1) * 255).rounded()) }
        return String(format: "#%02X%02X%02X", bytes[0], bytes[1], bytes[2])
    }

    private static func filled(_ text: String?) -> String? {
        text.flatMap { $0.isEmpty ? nil : $0 }
    }
}
