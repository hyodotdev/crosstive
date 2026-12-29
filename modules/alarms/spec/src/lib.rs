//! Spec of the Alarms module: declarations only.

/// Alarms and timers that ring like those of the phone's own clock: also when
/// the app is closed, the phone is locked, or its sound is off. Implemented in
/// Swift with AlarmKit, from iOS 26, and in Kotlin.
#[crosstive::module(name = "Alarms", kind = "platform", platforms(android, ios))]
pub trait Alarms {
    /// Whether this device has alarms for apps: iOS from 26, and every Android.
    fn is_available(&self) -> bool;

    /// Whether the user lets the app ring, without asking.
    async fn permission(&self) -> Result<AlarmPermission, AlarmsError>;

    /// Asks the user. On Android it asks for notifications, and opens the
    /// settings screen for alarms where the user turns them on; while the app
    /// is not on screen, it fails with `Failed`.
    #[crosstive::requires(
        ios = "NSAlarmKitUsageDescription",
        android = "android.permission.POST_NOTIFICATIONS"
    )]
    async fn request_permission(&self) -> Result<AlarmPermission, AlarmsError>;

    /// Rings at a time of the day: the next time it is that late, or on certain
    /// days of every week. It keeps to the clock when the user travels. An alarm
    /// with the same `id` is replaced.
    async fn set_alarm(&self, alarm: Alarm, time: ClockTime) -> Result<(), AlarmsError>;

    /// Rings once, at a moment given in milliseconds since 1970.
    async fn set_alarm_at(&self, alarm: Alarm, at: f64) -> Result<(), AlarmsError>;

    /// Rings after a while, and shows the time that is left until then on the
    /// lock screen.
    async fn set_timer(&self, alarm: Alarm, duration_ms: f64) -> Result<(), AlarmsError>;

    /// Stops the time of a timer, or of an alarm that snoozes.
    async fn pause_timer(&self, id: String) -> Result<(), AlarmsError>;

    /// Lets the time go on.
    async fn resume_timer(&self, id: String) -> Result<(), AlarmsError>;

    /// Silences an alarm that rings. One that repeats rings again on its next
    /// day.
    async fn stop(&self, id: String) -> Result<(), AlarmsError>;

    /// Takes an alarm or a timer away for good, also while it rings. Does
    /// nothing when there is none.
    async fn remove(&self, id: String) -> Result<(), AlarmsError>;

    /// Every alarm and timer of the app that will ring or rings.
    async fn all(&self) -> Result<Vec<SetAlarm>, AlarmsError>;

    /// An alarm rings, waits, goes on, or is over, by the app or by the user.
    #[crosstive::event]
    fn changed(&self) -> AlarmChange;
}

/// What the user sees and hears when it rings.
#[crosstive::record]
pub struct Alarm {
    /// Names the alarm for the other members, such as `morning`.
    pub id: String,
    /// What it is for, such as "Wake up".
    pub title: String,
    /// Adds a button that lets it ring again after this many minutes.
    pub snooze_minutes: Option<u32>,
    /// A sound of the app instead of the system's: an address of a file. iOS
    /// plays WAV, AIFF, and CAF files of up to 30 seconds.
    pub sound_uri: Option<String>,
    /// The color of its buttons, as `#RRGGBB`. The system's blue unless set.
    pub color: Option<String>,
    /// The words on its buttons in the user's language. English unless set.
    pub labels: Option<AlarmLabels>,
}

/// The words on the buttons of an alarm.
#[crosstive::record]
pub struct AlarmLabels {
    /// Silences it. iOS shows its own word.
    pub stop: Option<String>,
    /// Lets it ring again later.
    pub snooze: Option<String>,
    /// Stops the time of a timer.
    pub pause: Option<String>,
    /// Lets the time go on.
    pub resume: Option<String>,
    /// Says that the time stands still.
    pub paused: Option<String>,
}

/// A time of the day.
#[crosstive::record]
pub struct ClockTime {
    /// From 0 to 23.
    pub hour: u32,
    /// From 0 to 59.
    pub minute: u32,
    /// The days of every week it rings on. Once unless given.
    pub weekdays: Option<Vec<Weekday>>,
}

/// A day of the week.
#[crosstive::enumeration]
pub enum Weekday {
    /// Monday.
    Monday,
    /// Tuesday.
    Tuesday,
    /// Wednesday.
    Wednesday,
    /// Thursday.
    Thursday,
    /// Friday.
    Friday,
    /// Saturday.
    Saturday,
    /// Sunday.
    Sunday,
}

/// An alarm or a timer that the app set.
#[crosstive::record]
pub struct SetAlarm {
    /// The one given to it.
    pub id: String,
    /// The one given to it.
    pub title: String,
    /// What it does now.
    pub state: AlarmState,
    /// When it rings next, in milliseconds since 1970. `None` while it is
    /// paused or rings, and on iOS after a pause or a snooze.
    pub rings_at: Option<f64>,
}

/// What an alarm does.
#[crosstive::enumeration]
pub enum AlarmState {
    /// It waits for its time.
    Scheduled,
    /// Its time runs down: a timer, or an alarm that snoozes.
    CountingDown,
    /// Its time stands still.
    Paused,
    /// It rings.
    Ringing,
}

/// What became of an alarm.
#[crosstive::record]
pub struct AlarmChange {
    /// The one given to it.
    pub id: String,
    /// What it does now, or `None` when it is over.
    pub state: Option<AlarmState>,
}

/// Whether the app may ring.
#[crosstive::enumeration]
pub enum AlarmPermission {
    /// The user was not asked yet.
    NotAsked,
    /// The app may.
    Granted,
    /// The user does not want it. They change it in the settings.
    Denied,
}

/// Why an Alarms operation failed.
#[crosstive::error]
pub enum AlarmsError {
    /// This device has no alarms for apps, such as an iPhone before iOS 26.
    Unavailable,
    /// The app may not ring. Call `request_permission` first.
    PermissionDenied,
    /// A value cannot be used.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// There is no alarm with this `id` in a state for this.
    NotFound,
    /// The app has as many alarms as the system allows.
    TooMany,
    /// The sound could not be read.
    Unreadable,
    /// The app is not on screen, where the system asks the user.
    Busy,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
