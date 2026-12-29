//! Spec of the Health module: declarations only.

/// Reads and writes the health data that the user keeps on the phone: Apple
/// Health on iOS, Health Connect on Android. Implemented in Swift and Kotlin.
#[crosstive::module(name = "Health", kind = "platform", platforms(android, ios))]
pub trait Health {
    /// Whether the phone keeps health data that apps can use.
    async fn state(&self) -> Result<HealthState, HealthError>;

    /// Opens Health Connect, where the user sees and removes what apps may do.
    /// While the state is `NeedsInstall`, opens Google Play to install it.
    #[crosstive::platforms(android)]
    fn open_settings_android(&self) -> Result<(), HealthError>;

    /// Asks the user for these kinds of data, and resolves when the system's
    /// screen closes. It shows nothing when the user answered for all of them.
    #[crosstive::requires(ios = "NSHealthShareUsageDescription")]
    #[crosstive::requires(ios = "NSHealthUpdateUsageDescription")]
    async fn request_permission(&self, access: HealthAccess) -> Result<(), HealthError>;

    /// What the user answered for one kind of data. iOS never tells an app
    /// that it may not read: it answers `Unknown`, and a read finds nothing.
    async fn permission(
        &self,
        kind: HealthKind,
        access: HealthAccessKind,
    ) -> Result<HealthPermission, HealthError>;

    /// One number for a time: the sum of what adds up, such as steps, and the
    /// average of what does not, such as the heart rate. The system counts
    /// what a phone and a watch both measured once. Nothing without data.
    async fn total(&self, kind: HealthKind, range: HealthRange)
    -> Result<Option<f64>, HealthError>;

    /// The same as `total` for each hour, day, week, or month in a time, for a
    /// chart. A part without data has no value.
    async fn totals(
        &self,
        kind: HealthKind,
        range: HealthRange,
        every: HealthPeriod,
    ) -> Result<Vec<HealthTotal>, HealthError>;

    /// The single measurements that start in a time, the newest first.
    async fn samples(
        &self,
        kind: HealthKind,
        range: HealthRange,
        limit: Option<u32>,
    ) -> Result<Vec<HealthSample>, HealthError>;

    /// Adds measurements, and returns their IDs for `remove`.
    async fn add(
        &self,
        kind: HealthKind,
        samples: Vec<NewHealthSample>,
    ) -> Result<Vec<String>, HealthError>;

    /// Removes measurements that this app added.
    /// A workout goes with the distance and the energy it was added with.
    async fn remove(&self, kind: HealthKind, ids: Vec<String>) -> Result<(), HealthError>;

    /// The stages of sleep that start in a time, the oldest first. A night that
    /// began before the time gives only its later ones.
    async fn sleep(&self, range: HealthRange) -> Result<Vec<SleepStage>, HealthError>;

    /// Adds a night. Android keeps the parts of `InBed` that no other stage
    /// covers.
    async fn add_sleep(&self, stages: Vec<NewSleepStage>) -> Result<(), HealthError>;

    /// The workouts in a time, the newest first.
    async fn workouts(&self, range: HealthRange) -> Result<Vec<Workout>, HealthError>;

    /// Adds a workout, and returns its ID.
    async fn add_workout(&self, workout: NewWorkout) -> Result<String, HealthError>;
}

/// Whether health data can be used.
#[crosstive::enumeration]
pub enum HealthState {
    /// It can.
    Available,
    /// Android 9 to 13: Health Connect is missing or too old.
    NeedsInstall,
    /// The device keeps none, such as an older Android phone or iPad.
    Unavailable,
}

/// A kind of data, with the unit of its values.
#[crosstive::enumeration]
pub enum HealthKind {
    /// Steps.
    Steps,
    /// Walking and running, in meters. On Android, every way.
    Distance,
    /// Energy used by moving, in kilocalories.
    ActiveEnergy,
    /// Floors climbed.
    Floors,
    /// Heart rate, in beats a minute.
    HeartRate,
    /// Heart rate at rest, in beats a minute.
    RestingHeartRate,
    /// How much the time between beats varies, in milliseconds: SDNN on iOS,
    /// RMSSD on Android, which cannot be compared.
    HeartRateVariability,
    /// Oxygen in the blood, in percent.
    BloodOxygen,
    /// Breaths a minute.
    RespiratoryRate,
    /// Body temperature, in degrees Celsius.
    BodyTemperature,
    /// Blood glucose, in millimoles a liter.
    BloodGlucose,
    /// Weight, in kilograms.
    Weight,
    /// Height, in meters.
    Height,
    /// Body fat, in percent.
    BodyFat,
    /// Water drunk, in liters.
    Water,
    /// Sleep, for `sleep` and `add_sleep`, and for permissions.
    Sleep,
    /// Workouts, for `workouts` and `add_workout`, and for permissions.
    Workouts,
}

/// What to ask the user for.
#[crosstive::record]
pub struct HealthAccess {
    /// What the app reads. Nothing unless set.
    pub read: Option<Vec<HealthKind>>,
    /// What the app adds and removes. Nothing unless set.
    pub write: Option<Vec<HealthKind>>,
}

/// What the app does with a kind of data.
#[crosstive::enumeration]
pub enum HealthAccessKind {
    /// It reads it.
    Read,
    /// It adds and removes it.
    Write,
}

/// What the user answered.
#[crosstive::enumeration]
pub enum HealthPermission {
    /// The app may.
    Granted,
    /// The app may not. Android does not tell this from `NotAsked`.
    Denied,
    /// The user was not asked yet.
    NotAsked,
    /// The user was asked, and iOS does not tell the answer.
    Unknown,
}

/// A span of time.
#[crosstive::record]
pub struct HealthRange {
    /// Its start, in milliseconds since 1970.
    pub start: f64,
    /// Its end. Now unless set.
    pub end: Option<f64>,
}

/// The parts of a time, in the user's calendar and time zone.
#[crosstive::enumeration]
pub enum HealthPeriod {
    /// Hours.
    Hour,
    /// Days from midnight.
    Day,
    /// Weeks, which start with the day of `start`.
    Week,
    /// Months, which start with the day of `start`.
    Month,
}

/// The number for a part of a time.
#[crosstive::record]
pub struct HealthTotal {
    /// The part's start, in milliseconds since 1970.
    pub start: f64,
    /// The part's end.
    pub end: f64,
    /// The sum or average. Nothing without data.
    pub value: Option<f64>,
}

/// A measurement.
#[crosstive::record]
pub struct HealthSample {
    /// Identifies it for `remove`.
    pub id: String,
    /// When it started, in milliseconds since 1970.
    pub start: f64,
    /// When it ended. The same as `start` for a moment.
    pub end: f64,
    /// The value, in the unit of its kind.
    pub value: f64,
    /// The app that added it: a bundle ID or package name.
    pub source: String,
}

/// A measurement to add.
#[crosstive::record]
pub struct NewHealthSample {
    /// The value, in the unit of its kind.
    pub value: f64,
    /// When it started, in milliseconds since 1970.
    pub start: f64,
    /// When it ended. Needed for what adds up over time, such as steps.
    pub end: Option<f64>,
}

/// How someone slept.
#[crosstive::enumeration]
pub enum SleepKind {
    /// In bed, asleep or not.
    InBed,
    /// Awake during the night.
    Awake,
    /// Asleep, without a stage.
    Asleep,
    /// Light sleep.
    Light,
    /// Deep sleep.
    Deep,
    /// Dreaming.
    Rem,
}

/// A part of a night.
#[crosstive::record]
pub struct SleepStage {
    /// How the user slept.
    pub kind: SleepKind,
    /// When it started, in milliseconds since 1970.
    pub start: f64,
    /// When it ended.
    pub end: f64,
    /// The app that added it: a bundle ID or package name.
    pub source: String,
}

/// A part of a night to add.
#[crosstive::record]
pub struct NewSleepStage {
    /// How the user slept.
    pub kind: SleepKind,
    /// When it started, in milliseconds since 1970.
    pub start: f64,
    /// When it ended.
    pub end: f64,
}

/// What someone did in a workout.
#[crosstive::enumeration]
pub enum WorkoutKind {
    /// Walking.
    Walking,
    /// Running.
    Running,
    /// Cycling.
    Cycling,
    /// Hiking.
    Hiking,
    /// Swimming.
    Swimming,
    /// Rowing.
    Rowing,
    /// Strength training.
    Strength,
    /// Interval training.
    Intervals,
    /// Yoga.
    Yoga,
    /// Pilates.
    Pilates,
    /// Dancing.
    Dancing,
    /// Climbing.
    Climbing,
    /// Tennis.
    Tennis,
    /// Badminton.
    Badminton,
    /// Football, which is soccer in the United States.
    Football,
    /// Basketball.
    Basketball,
    /// Golf.
    Golf,
    /// Skiing.
    Skiing,
    /// Martial arts.
    MartialArts,
    /// Anything else.
    Other,
}

/// A workout.
#[crosstive::record]
pub struct Workout {
    /// Identifies it.
    pub id: String,
    /// What the user did.
    pub kind: WorkoutKind,
    /// When it started, in milliseconds since 1970.
    pub start: f64,
    /// When it ended.
    pub end: f64,
    /// The way, in meters.
    pub distance: Option<f64>,
    /// The energy, in kilocalories.
    pub energy: Option<f64>,
    /// The app that added it: a bundle ID or package name.
    pub source: String,
}

/// A workout to add.
#[crosstive::record]
pub struct NewWorkout {
    /// What the user did.
    pub kind: WorkoutKind,
    /// When it started, in milliseconds since 1970.
    pub start: f64,
    /// When it ended.
    pub end: f64,
    /// The way, in meters. Needs the write permission of `Distance`.
    pub distance: Option<f64>,
    /// The energy, in kilocalories. Needs the write permission of
    /// `ActiveEnergy`.
    pub energy: Option<f64>,
}

/// Why a health operation failed.
#[crosstive::error]
pub enum HealthError {
    /// The device keeps no health data, or Health Connect is missing.
    Unavailable,
    /// The user did not allow it.
    PermissionDenied,
    /// The app is not set up for this kind of data.
    NotConfigured {
        /// What is missing.
        message: String,
    },
    /// A value of the call is wrong, such as a range that ends before it starts.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The app is not on screen, or asks already.
    Busy,
    /// The system locks the data while the phone is locked.
    Locked,
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
