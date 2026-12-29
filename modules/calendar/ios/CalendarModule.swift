import CrosstiveRuntime
import EventKit
import Foundation

/// The Swift implementation of the Calendar module.
final class CalendarModule: CalendarSpec {
    private let events = DeviceEvents()

    init() {}

    func showNew(event: EventDetails) async throws(CalendarError) -> Bool? {
        let plan = try EventPlan(event, device: .current)
        let link = try EventFields.link(event.urlIOS)
        if #unavailable(iOS 17) {
            // Before iOS 17 the form runs inside the app and needs its access.
            guard try await requestPermission() == .granted else { throw .permissionDenied }
        }
        return try await EventScreen.create(event, plan, link)
    }

    func requestPermission() async throws(CalendarError) -> CalendarPermission {
        // A refusal is no error here; the status tells what the user answered.
        if #available(iOS 17, *) {
            _ = try? await EKEventStore().requestFullAccessToEvents()
        } else {
            _ = try? await EKEventStore().requestAccess(to: .event)
        }
        return DeviceEvents.access
    }

    func permission() async -> CalendarPermission { DeviceEvents.access }

    func calendars() async throws(CalendarError) -> [DeviceCalendar] {
        try await events.calendars()
    }

    func addCalendar(calendar: NewCalendar) async throws(CalendarError) -> String {
        try await events.addCalendar(calendar.title, EventPlan.color(calendar))
    }

    func removeCalendar(id: String) async throws(CalendarError) {
        try await events.removeCalendar(id)
    }

    func events(query: EventQuery) async throws(CalendarError) -> [CalendarEvent] {
        try await events.find(query, in: EventPlan.range(query))
    }

    func add(event: EventDetails) async throws(CalendarError) -> String {
        guard event.title != nil else { throw .invalidInput(message: "`title` is missing.") }
        let plan = try EventPlan(event, device: .current)
        return try await events.add(event, plan, EventFields.link(event.urlIOS))
    }

    func update(
        id: String, event: EventDetails, options: OccurrenceOptions
    ) async throws(CalendarError) -> String {
        try EventPlan.check(event, options)
        return try await events.update(id, event, EventFields.link(event.urlIOS), options)
    }

    func remove(id: String, options: OccurrenceOptions) async throws(CalendarError) {
        _ = try EventPlan.at(options)
        try await events.remove(id, options)
    }
}

/// The events on the device. An actor, since what a store returns belongs to one thread at a time.
private actor DeviceEvents {
    private var made: (store: EKEventStore, access: CalendarPermission)?

    /// A store shows what the user allowed when it was made, so another access needs a new one.
    private var store: EKEventStore {
        let access = Self.access
        if let made, made.access == access { return made.store }
        let store = EKEventStore()
        made = (store, access)
        return store
    }

    static var access: CalendarPermission {
        let status = EKEventStore.authorizationStatus(for: .event)
        if #available(iOS 17, *) {
            switch status {
            case .fullAccess: return .granted
            case .writeOnly: return .addOnly
            case .notDetermined: return .notAsked
            default: return .denied
            }
        } else {
            switch status {
            // `authorized` before iOS 17, with the same value.
            case .fullAccess: return .granted
            case .notDetermined: return .notAsked
            default: return .denied
            }
        }
    }

    func calendars() throws(CalendarError) -> [DeviceCalendar] {
        try requireAccess()
        let standard = store.defaultCalendarForNewEvents?.calendarIdentifier
        return store.calendars(for: .event)
            .sorted {
                let isFirst = $0.calendarIdentifier == standard
                guard isFirst == ($1.calendarIdentifier == standard) else { return isFirst }
                return $0.title.localizedStandardCompare($1.title) == .orderedAscending
            }
            .map(EventFields.read)
    }

    func addCalendar(_ title: String, _ color: UInt32?) throws(CalendarError) -> String {
        try requireAccess()
        let standard = store.defaultCalendarForNewEvents?.source.map { [$0] } ?? []
        let sources = store.sources.filter { ![.subscribed, .birthdays].contains($0.sourceType) }
        let ordered =
            standard + sources.filter { $0.sourceType == .local }
            + sources.filter { $0.sourceType != .local }
        var refusal = CalendarError.readOnly
        // Some accounts, such as an Exchange one, may take no new calendar.
        for id in ordered.map(\.sourceIdentifier) {
            guard let source = store.source(withIdentifier: id) else { continue }
            let calendar = EKCalendar(for: .event, eventStore: store)
            calendar.title = title
            calendar.source = source
            if let color { calendar.cgColor = EventFields.color(color) }
            do throws(CalendarError) {
                try commit { try store.saveCalendar(calendar, commit: true) }
            } catch {
                refusal = error
                continue
            }
            Self.added += [calendar.calendarIdentifier]
            return calendar.calendarIdentifier
        }
        throw refusal
    }

    func removeCalendar(_ id: String) throws(CalendarError) {
        try requireAccess()
        let calendar = try calendar(id)
        guard Self.added.contains(id) else { throw .readOnly }
        try commit { try store.removeCalendar(calendar, commit: true) }
        Self.added.removeAll { $0 == id }
    }

    /// The IDs of the calendars this app added, since EventKit does not tell whose one is.
    private static var added: [String] {
        get { storedAdded.load() ?? [] }
        set { storedAdded.save(newValue) }
    }

    private static let storedAdded = EarlyState<[String]>("calendar")

    func find(_ query: EventQuery, in range: ClosedRange<Date>) throws(CalendarError)
        -> [CalendarEvent]
    {
        try requireAccess()
        var calendars: [EKCalendar]?
        if let ids = query.calendarIds {
            var chosen: [EKCalendar] = []
            for id in ids { chosen.append(try calendar(id)) }
            // EventKit takes an empty list for every calendar.
            guard !chosen.isEmpty else { return [] }
            calendars = chosen
        }
        // EventKit cuts a search after four years, so a longer one runs in two parts, which may
        // both hold an event on their border.
        var found: Set<Occurrence> = []
        var series: [String: EKEvent] = [:]
        var events: [CalendarEvent] = []
        var start = range.lowerBound.addingTimeInterval(-1)
        let end = range.upperBound.addingTimeInterval(1)
        while start < end {
            let next = min(end, start.addingTimeInterval(1000 * 86_400))
            let search = store.predicateForEvents(
                withStart: start, end: next, calendars: calendars)
            for item in store.events(matching: search) {
                let id = EventFields.id(of: item)
                if EventFields.isRecurring(item), series[id] == nil {
                    // The first time it happens, which `item` may not be.
                    series[id] = store.event(withIdentifier: id) ?? item
                }
                guard let event = EventFields.read(item, series: series[id] ?? item),
                    EventPlan.touches(
                        start: Date(timeIntervalSince1970: event.startsAt / 1000),
                        end: Date(timeIntervalSince1970: event.endsAt / 1000), range),
                    found.insert(Occurrence(id: item.eventIdentifier, start: event.startsAt))
                        .inserted
                else { continue }
                events.append(event)
            }
            start = next
        }
        return events.sorted { ($0.startsAt, $0.endsAt, $0.id) < ($1.startsAt, $1.endsAt, $1.id) }
    }

    private struct Occurrence: Hashable {
        let id: String?
        let start: Double
    }

    func add(_ details: EventDetails, _ plan: EventPlan, _ link: URL?) throws(CalendarError)
        -> String
    {
        let access = Self.access
        // Without full access the app sees only the default calendar.
        guard access == .granted || (access == .addOnly && details.calendarId == nil) else {
            throw .permissionDenied
        }
        let event = EKEvent(eventStore: store)
        if let id = details.calendarId {
            event.calendar = try calendar(id)
        } else {
            event.calendar =
                store.defaultCalendarForNewEvents
                ?? store.calendars(for: .event).first { $0.allowsContentModifications }
        }
        guard event.calendar?.allowsContentModifications == true else { throw .readOnly }
        EventFields.write(details, plan, link, to: event)
        try commit { try store.save(event, span: .thisEvent, commit: true) }
        return EventFields.id(of: event)
    }

    func update(
        _ id: String, _ details: EventDetails, _ link: URL?, _ options: OccurrenceOptions
    ) throws(CalendarError) -> String {
        let series = try writable(id)
        let (event, span) = try occurrence(of: series, id, options)
        let end = span == .thisEvent ? nil : series.recurrenceRules?.first?.recurrenceEnd?.endDate
        let rest =
            options.following == true && event !== series
            ? EventFields.copy(event, of: series, in: store, repeating: details.repeats) : nil
        let kept = EventFields.times(of: rest ?? event).map {
            EventPlan.Kept(times: $0, until: end)
        }
        let plan = try EventPlan(details, device: .current, kept: kept)
        if let rest {
            guard plan.changes(details) else { return id }
            EventFields.write(details, plan, link, to: rest)
            try commit {
                try store.save(rest, span: .thisEvent, commit: false)
                try store.remove(event, span: .futureEvents, commit: true)
            }
            return EventFields.id(of: rest)
        }
        if let calendarId = details.calendarId, calendarId != event.calendar?.calendarIdentifier {
            let calendar = try calendar(calendarId)
            guard calendar.allowsContentModifications else { throw .readOnly }
            event.calendar = calendar
        }
        let day = EventFields.day(of: event)
        let rule = EventFields.namesDay(series) ? EventFields.rule(of: series, from: event) : nil
        EventFields.write(details, plan, link, to: event)
        // The rule names the day of the old start.
        if let rule, span == .futureEvents, details.repeats == nil,
            EventFields.day(of: event) != day
        {
            event.recurrenceRules = [rule]
        }
        // Saving an event without changes fails.
        guard event.hasChanges else { return id }
        try commit { try store.save(event, span: span, commit: true) }
        return EventFields.id(of: event)
    }

    func remove(_ id: String, _ options: OccurrenceOptions) throws(CalendarError) {
        let (event, span) = try occurrence(of: writable(id), id, options)
        try commit { try store.remove(event, span: span, commit: true) }
    }

    /// The time `options` names and what to change from there. `series` is the first time, whose
    /// future is every time.
    private func occurrence(
        of series: EKEvent, _ id: String, _ options: OccurrenceOptions
    ) throws(CalendarError) -> (EKEvent, EKSpan) {
        guard let at = try EventPlan.at(options) else { return (series, .futureEvents) }
        let search = store.predicateForEvents(
            withStart: at.addingTimeInterval(-1), end: at.addingTimeInterval(1),
            calendars: series.calendar.map { [$0] })
        let found = store.events(matching: search).first {
            EventFields.id(of: $0) == id
                && EventFields.read($0, series: series)?.startsAt == at.timeIntervalSince1970 * 1000
        }
        guard let found else { throw .notFound }
        guard options.following == true else { return (found, .thisEvent) }
        let isFirst =
            !EventFields.isRecurring(found) || found.occurrenceDate == series.startDate
        return (isFirst ? series : found, .futureEvents)
    }

    private func writable(_ id: String) throws(CalendarError) -> EKEvent {
        try requireAccess()
        guard let event = store.event(withIdentifier: id) else { throw .notFound }
        guard event.calendar?.allowsContentModifications == true else { throw .readOnly }
        return event
    }

    private func calendar(_ id: String) throws(CalendarError) -> EKCalendar {
        guard let calendar = store.calendar(withIdentifier: id),
            calendar.allowedEntityTypes.contains(.event)
        else { throw .notFound }
        return calendar
    }

    private func requireAccess() throws(CalendarError) {
        guard Self.access == .granted else { throw .permissionDenied }
    }

    private func commit(_ change: () throws -> Void) throws(CalendarError) {
        do {
            try change()
        } catch {
            // Forgets the change, which a later save would write.
            store.reset()
            throw Self.problem(error)
        }
    }

    private static func problem(_ error: any Error) -> CalendarError {
        let message = error.localizedDescription
        return switch (error as? EKError)?.code {
        case .eventStoreNotAuthorized: .permissionDenied
        case .eventNotMutable, .noCalendar, .calendarReadOnly, .calendarIsImmutable,
            .calendarDoesNotAllowEvents, .invitesCannotBeMoved, .calendarSourceCannotBeModified,
            .sourceDoesNotAllowCalendarAddDelete:
            .readOnly
        case .datesInverted, .durationGreaterThanRecurrence, .alarmGreaterThanRecurrence,
            .startDateTooFarInFuture:
            .invalidInput(message: message)
        default: .failed(message: message)
        }
    }
}
