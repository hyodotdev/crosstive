//! Spec of the Calendar module: declarations only.
//!
//! A moment is in milliseconds since 1970. An all-day event is given by
//! days instead, as `2026-12-22`, so no time zone moves it.

/// Reads and changes the events in the device's calendars, and lets the
/// user add one in the system's own screen, which needs no permission.
/// Implemented in Swift and Kotlin.
#[crosstive::module(name = "Calendar", kind = "platform", platforms(android, ios))]
pub trait Calendar {
    /// Opens the system's screen for a new event, filled in, for the user
    /// to save. Needs no permission, except on iOS 15 and 16, which ask for
    /// it. Returns whether they saved it; Android does not tell and returns
    /// `None`, and does not take `reminders`. iOS 15 and 16 look up guests in
    /// the contacts, and stop an app without the text for them.
    #[crosstive::requires(ios = "NSContactsUsageDescription")]
    async fn show_new(&self, event: EventDetails) -> Result<Option<bool>, CalendarError>;

    /// Asks for the calendars the first time, and returns the access the
    /// user gave. Later calls return it without asking, except on Android,
    /// which asks once more after a refusal.
    #[crosstive::requires(
        ios = "NSCalendarsFullAccessUsageDescription",
        ios = "NSCalendarsUsageDescription",
        android = "android.permission.READ_CALENDAR",
        android = "android.permission.WRITE_CALENDAR"
    )]
    async fn request_permission(&self) -> Result<CalendarAccess, CalendarError>;

    /// The access the user gave so far, without asking.
    async fn permission(&self) -> CalendarAccess;

    /// The calendars on the device, the default one for new events first.
    async fn calendars(&self) -> Result<Vec<DeviceCalendar>, CalendarError>;

    /// Adds a calendar of the app's own and returns its ID. On Android it is
    /// on this device only.
    async fn add_calendar(&self, calendar: NewCalendar) -> Result<String, CalendarError>;

    /// Deletes a calendar that `add_calendar` added, with its events. Any
    /// other one fails with `ReadOnly`.
    async fn remove_calendar(&self, id: String) -> Result<(), CalendarError>;

    /// The events that touch the time between two moments, by their start.
    /// A repeating event is there once for each time it happens. The
    /// moments are at most four years apart.
    async fn events(&self, query: EventQuery) -> Result<Vec<CalendarEvent>, CalendarError>;

    /// Adds an event and returns its ID. It needs a title and its times.
    async fn add(&self, event: EventDetails) -> Result<String, CalendarError>;

    /// Replaces the fields of an event that are set, and keeps the others. An
    /// empty text or list clears a field. A repeating event changes every
    /// time it happens, and its times are those of the first one, unless
    /// `options` names one with `at`; its times are then the ones to change.
    /// Returns the ID the changed event has now. It is another one when
    /// `calendar_id` moved the event, or `following` made a new series.
    async fn update(
        &self,
        id: String,
        event: EventDetails,
        options: OccurrenceOptions,
    ) -> Result<String, CalendarError>;

    /// Deletes an event, with every time it repeats unless `options` names
    /// one.
    async fn remove(&self, id: String, options: OccurrenceOptions) -> Result<(), CalendarError>;
}

/// The access the user gave to the calendars.
#[crosstive::enumeration]
pub enum CalendarAccess {
    /// Read and change every event.
    Granted,
    /// Add events, and read none. iOS 17 or later.
    AddOnly,
    /// None.
    Denied,
    /// The app has not asked.
    NotAsked,
}

/// A calendar on the device.
#[crosstive::record]
pub struct DeviceCalendar {
    /// Identifies the calendar on this device.
    pub id: String,
    /// The name the user sees.
    pub title: String,
    /// The account it belongs to, such as an email address.
    pub account: Option<String>,
    /// Its color, as `#RRGGBB`.
    pub color: String,
    /// Whether the app can add and change its events.
    pub writable: bool,
}

/// A calendar to add.
#[crosstive::record]
pub struct NewCalendar {
    /// The name the user sees.
    pub title: String,
    /// Its color, as `#RRGGBB`. The module or the system chooses one unless
    /// set.
    pub color: Option<String>,
}

/// Which events `events` returns.
#[crosstive::record]
pub struct EventQuery {
    /// The first moment.
    pub from: f64,
    /// The last moment.
    pub to: f64,
    /// The calendars to look in. Every one unless set.
    pub calendar_ids: Option<Vec<String>>,
}

/// Which times of a repeating event to change or delete.
#[crosstive::record]
pub struct OccurrenceOptions {
    /// The `starts_at` of one time, as `events` returned it. Every time
    /// unless set. A moment at which the event does not start fails with
    /// `NotFound`. With it an update takes no `calendar_id`, and takes
    /// `repeats` only together with `following`.
    pub at: Option<f64>,
    /// Whether the times after `at` change too. `false` unless set. Needs
    /// `at`.
    pub following: Option<bool>,
}

/// The fields of an event to write. An event has `starts_at` and `ends_at`,
/// or, when it lasts all day, `first_day` and `last_day`.
#[crosstive::record]
pub struct EventDetails {
    /// What the event is.
    pub title: Option<String>,
    /// When it starts.
    pub starts_at: Option<f64>,
    /// When it ends, not before its start.
    pub ends_at: Option<f64>,
    /// The first day of an all-day event.
    pub first_day: Option<String>,
    /// The last day of an all-day event, which may be the first.
    pub last_day: Option<String>,
    /// The time zone it is written in, such as `Asia/Seoul`. A new event
    /// has the device's unless set.
    pub time_zone: Option<String>,
    /// Where it is.
    pub location: Option<String>,
    /// Text about it.
    pub notes: Option<String>,
    /// A link. iOS only.
    pub url: Option<String>,
    /// The calendar it goes into. A new event goes into the default one
    /// unless set.
    pub calendar_id: Option<String>,
    /// Minutes before the start at which the user is reminded.
    pub reminders: Option<Vec<u32>>,
    /// How it repeats. A new event happens once unless set. A `count` of 1
    /// makes a repeating event happen once.
    pub repeats: Option<RecurrenceDetails>,
}

/// How an event to write repeats.
#[crosstive::record]
pub struct RecurrenceDetails {
    /// The unit it repeats by.
    pub every: RecurrenceUnit,
    /// How many units pass between two times. `1` unless set.
    pub interval: Option<u32>,
    /// How many times it happens. Without an end unless set. Set this or
    /// `until`, not both.
    pub count: Option<u32>,
    /// The moment after which it no longer happens.
    pub until: Option<f64>,
}

/// How an event repeats.
#[crosstive::record]
pub struct Recurrence {
    /// The unit it repeats by.
    pub every: RecurrenceUnit,
    /// How many units pass between two times.
    pub interval: Option<u32>,
    /// How many times it happens, when that ends it.
    pub count: Option<u32>,
    /// The moment after which it no longer happens, when that ends it.
    pub until: Option<f64>,
}

/// The unit an event repeats by.
#[crosstive::enumeration]
pub enum RecurrenceUnit {
    /// By days.
    Day,
    /// By weeks, on the weekday of the start.
    Week,
    /// By months, on the day of the start.
    Month,
    /// By years, on the date of the start.
    Year,
}

/// An event in a calendar.
#[crosstive::record]
pub struct CalendarEvent {
    /// Identifies the event on this device; every time a repeating event
    /// happens has the same one.
    pub id: String,
    /// The calendar it is in.
    pub calendar_id: String,
    /// What the event is.
    pub title: String,
    /// When it starts; for an all-day event, midnight on the device.
    pub starts_at: f64,
    /// When it ends; for an all-day event, midnight after its last day.
    pub ends_at: f64,
    /// The first day, when it lasts all day.
    pub first_day: Option<String>,
    /// The last day, when it lasts all day.
    pub last_day: Option<String>,
    /// Where it is.
    pub location: Option<String>,
    /// Text about it.
    pub notes: Option<String>,
    /// A link. iOS only.
    pub url: Option<String>,
    /// Minutes before the start at which the user is reminded.
    pub reminders: Vec<u32>,
    /// The time zone it is written in. None for an all-day event.
    pub time_zone: Option<String>,
    /// Whether it repeats.
    pub recurring: bool,
    /// How it repeats. None also for a way `Recurrence` cannot tell, such as
    /// the first Monday of a month; `recurring` is then `true`.
    pub repeats: Option<Recurrence>,
    /// When a repeating event starts for the first time. `starts_at` for an
    /// event that happens once.
    pub series_starts_at: f64,
    /// The day of that start, when it lasts all day.
    pub series_first_day: Option<String>,
}

/// Why a Calendar operation failed.
#[crosstive::error]
pub enum CalendarError {
    /// The user did not allow the calendars, or only allowed adding events.
    PermissionDenied,
    /// No event or calendar has this ID, or the event does not start at `at`.
    NotFound,
    /// The calendar cannot be changed, the device has none that can, or the
    /// app did not add the calendar it wants to delete.
    ReadOnly,
    /// The app is not on screen, or the screen is already open.
    Busy,
    /// A title, a time, a day, a time zone, or a recurrence is missing or
    /// wrong, or does not go with the options.
    InvalidEvent {
        /// Which field, and why.
        message: String,
    },
    /// The title of a new calendar is empty, or its color is not `#RRGGBB`.
    InvalidCalendar {
        /// Which field, and why.
        message: String,
    },
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
