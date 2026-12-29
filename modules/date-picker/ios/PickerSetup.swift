import UIKit

/// What a `UIDatePicker` shows, read from `pick`'s options or a view's props.
struct PickerSetup {
    let mode: DateMode
    /// The calendar values are read and written in; the picker shows its time zone.
    let calendar: Calendar
    /// The value shown first, within `minimum` and `maximum`.
    let value: Date
    let minimum: Date?
    let maximum: Date?
    /// `nil` leaves the picker on the user's language and clock.
    let locale: Locale?
    let minuteInterval: Int

    init(
        mode: DateMode?, value: String?, minimum: String?, maximum: String?, locale: String?,
        hour24: Bool?, minuteIntervalIOS: UInt32?
    ) throws(DatePickerError) {
        let mode = mode ?? .date
        let calendar = DateText.calendar(mode)
        let form =
            switch mode {
            case .date: "a date such as 2026-12-22"
            case .time: "a time such as 14:30"
            case .dateTime: "a date and time such as 2026-12-22T14:30"
            }
        func read(_ text: String, _ name: String, _ part: DayPart) throws(DatePickerError) -> Date {
            guard let date = Self.date(text, mode, calendar, part) else {
                throw .invalidInput(message: "`\(name)` \"\(text)\" is not \(form).")
            }
            return date
        }
        var lowest: Date?
        var highest: Date?
        if let minimum { lowest = try read(minimum, "minimum", .first) }
        if let maximum { highest = try read(maximum, "maximum", .last) }
        // Texts of one form sort as their values do.
        if let minimum, let maximum, minimum > maximum {
            throw .invalidInput(message: "`minimum` \(minimum) is after `maximum` \(maximum).")
        }
        let interval = Int(minuteIntervalIOS ?? 1)
        guard (1...30).contains(interval), 60 % interval == 0 else {
            throw .invalidInput(
                message: "`minuteIntervalIOS` \(interval) does not divide 60 or is more than 30.")
        }
        let now = DateText.text(Date(), mode, in: DateText.calendar(.date))
        let shown = try read(value ?? now, "value", .noon)

        self.mode = mode
        self.calendar = calendar
        self.value = min(max(shown, lowest ?? shown), highest ?? shown)
        self.minimum = lowest
        self.maximum = highest
        self.locale = Self.locale(locale, hour24: hour24)
        self.minuteInterval = interval
    }

    /// The date a picker shows for the value `text`, or `nil` when it is not in this setup's form.
    func date(_ text: String) -> Date? {
        Self.date(text, mode, calendar, .noon)
    }

    /// The text of `date` in this setup's mode.
    func text(_ date: Date) -> String {
        DateText.text(date, mode, in: calendar)
    }

    /// Shows everything but the value, which the caller sets.
    @MainActor func configure(_ picker: UIDatePicker) {
        picker.datePickerMode =
            switch mode {
            case .date: .date
            case .time: .time
            case .dateTime: .dateAndTime
            }
        picker.timeZone = calendar.timeZone
        picker.locale = locale
        picker.minuteInterval = minuteInterval
        picker.minimumDate = minimum
        picker.maximumDate = maximum
    }

    /// Which minute of a day stands for it. Noon exists in every time zone; a bound is the
    /// day's first or last minute.
    private enum DayPart: Int {
        case first = 0
        case noon = 720
        case last = 1439
    }

    private static func date(
        _ text: String, _ mode: DateMode, _ calendar: Calendar, _ part: DayPart
    )
        -> Date?
    {
        guard var fields = DateText.components(text, mode) else { return nil }
        if mode == .date {
            fields.hour = part.rawValue / 60
            fields.minute = part.rawValue % 60
        }
        return calendar.date(from: fields)
    }

    /// The locale with the hour cycle the user or the app chose. UIDatePicker draws its clock
    /// in its locale's hour cycle, and has no other switch for 12 or 24 hours.
    private static func locale(_ tag: String?, hour24: Bool?) -> Locale? {
        guard tag != nil || hour24 != nil else { return nil }
        let base = tag.map(Locale.init(identifier:)) ?? .current
        let users = DateFormatter.dateFormat(fromTemplate: "j", options: 0, locale: .current) ?? ""
        let uses24 = hour24 ?? users.contains { $0 == "H" || $0 == "k" }
        if #available(iOS 16, *) {
            var components = Locale.Components(locale: base)
            components.hourCycle = uses24 ? .zeroToTwentyThree : .oneToTwelve
            return Locale(components: components)
        } else {
            var components = Locale.components(fromIdentifier: base.identifier)
            components["hours"] = uses24 ? "h23" : "h12"
            return Locale(identifier: Locale.identifier(fromComponents: components))
        }
    }
}

extension UIUserInterfaceStyle {
    /// The device's own unless `dark` is set.
    init(dark: Bool?) { self = dark.map { $0 ? .dark : .light } ?? .unspecified }
}
