import Foundation

/// Reads and writes values as the module's text: `2026-12-22`, `14:30`, or
/// `2026-12-22T14:30`, with ASCII digits, in the Gregorian calendar.
enum DateText {
    /// The calendar a mode's values are read in. A time of day has no date, so it is read on
    /// one fixed day in GMT, where every minute exists; a date is read in the device's zone.
    static func calendar(_ mode: DateMode) -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        if mode == .time, let gmt = TimeZone(secondsFromGMT: 0) { calendar.timeZone = gmt }
        return calendar
    }

    /// The fields `text` names, or `nil` when it is not in the form of `mode` or names no such day
    /// or time. A time gets the fixed day of `calendar(.time)`.
    static func components(_ text: String, _ mode: DateMode) -> DateComponents? {
        let characters = Array(text.utf8)
        let (date, time): (Int?, Int?) =
            switch mode {
            case .date: (0, nil)
            case .time: (nil, 0)
            case .dateTime: (0, 11)
            }
        let length = (date == nil ? 0 : 10) + (time == nil ? 0 : 5) + (mode == .dateTime ? 1 : 0)
        guard characters.count == length else { return nil }
        if mode == .dateTime, characters[10] != UInt8(ascii: "T") { return nil }

        func number(_ start: Int, _ count: Int) -> Int? {
            var value = 0
            for character in characters[start..<start + count] {
                guard (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(character) else {
                    return nil
                }
                value = value * 10 + Int(character - UInt8(ascii: "0"))
            }
            return value
        }

        var components = DateComponents(year: 2001, month: 1, day: 1, hour: 0, minute: 0)
        if let start = date {
            guard characters[start + 4] == UInt8(ascii: "-"),
                characters[start + 7] == UInt8(ascii: "-"),
                let year = number(start, 4), let month = number(start + 5, 2),
                let day = number(start + 8, 2), year >= 1, (1...12).contains(month),
                day >= 1, day <= days(month, of: year)
            else { return nil }
            components.year = year
            components.month = month
            components.day = day
        }
        if let start = time {
            guard characters[start + 2] == UInt8(ascii: ":"),
                let hour = number(start, 2), let minute = number(start + 3, 2),
                hour < 24, minute < 60
            else { return nil }
            components.hour = hour
            components.minute = minute
        }
        return components
    }

    /// `date` as the text of `mode`, read in `calendar`. Seconds are dropped.
    static func text(_ date: Date, _ mode: DateMode, in calendar: Calendar) -> String {
        let fields = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
        let day = String(
            format: "%04d-%02d-%02d", fields.year ?? 1, fields.month ?? 1, fields.day ?? 1)
        let time = String(format: "%02d:%02d", fields.hour ?? 0, fields.minute ?? 0)
        switch mode {
        case .date: return day
        case .time: return time
        case .dateTime: return "\(day)T\(time)"
        }
    }

    private static func days(_ month: Int, of year: Int) -> Int {
        switch month {
        case 2: year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) ? 29 : 28
        case 4, 6, 9, 11: 30
        default: 31
        }
    }
}
