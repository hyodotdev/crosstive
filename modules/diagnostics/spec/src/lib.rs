//! Spec of the Diagnostics module: declarations only.

/// Tells why the app crashed or froze for a user, how long it takes to start,
/// and how much memory it uses. It sends nothing anywhere: the app decides what
/// to do with it. Implemented in Swift with MetricKit, in Kotlin, and in
/// TypeScript on the web.
#[crosstive::module(
    name = "Diagnostics",
    kind = "platform",
    platforms(android, ios, tvos, web)
)]
pub trait Diagnostics {
    /// How long this start of the app took, as far as it got.
    fn startup(&self) -> Startup;

    /// Notes that the user can use the app now, which ends the measurement of
    /// `ready_ms`. Call it when the first screen has its content. Only the first
    /// call counts. Android tells Google Play too.
    fn mark_ready(&self);

    /// How much memory the app uses now.
    #[crosstive::platforms(android, ios, tvos)]
    async fn memory(&self) -> Result<MemoryUse, DiagnosticsError>;

    /// What went wrong in earlier runs of the app, the oldest first. A report
    /// stays until `remove`, so one that the app could not send is not lost.
    /// iOS hands over a report within moments of a later start, so ask again
    /// when the app comes back to the screen.
    #[crosstive::platforms(android, ios)]
    async fn reports(&self) -> Result<Vec<DiagnosticReport>, DiagnosticsError>;

    /// Forgets reports, such as those the app sent.
    #[crosstive::platforms(android, ios)]
    async fn remove(&self, ids: Vec<String>) -> Result<(), DiagnosticsError>;
}

/// How long the app took to start, in milliseconds since the user opened it.
#[crosstive::record]
pub struct Startup {
    /// When the first screen showed. Missing until then, and in an app that
    /// started without a screen, such as for a notification.
    pub first_screen_ms: Option<f64>,
    /// When the app called `mark_ready`. Missing until then, and in an app that
    /// started without a screen.
    pub ready_ms: Option<f64>,
}

/// How much memory the app uses.
#[crosstive::record]
pub struct MemoryUse {
    /// The memory that counts against the app, in bytes.
    pub used_bytes: f64,
    /// How much more it can use before the system may end it, in bytes. Missing
    /// where the system does not tell, such as in the iOS Simulator.
    pub available_bytes: Option<f64>,
}

/// One thing that went wrong.
#[crosstive::record]
pub struct DiagnosticReport {
    /// Names the report for `remove`.
    pub id: String,
    /// What went wrong.
    pub kind: DiagnosticKind,
    /// When, in milliseconds since 1970. iOS before 27 tells only the day.
    pub at_ms: f64,
    /// The version of the app that had the problem, where the system tells it.
    pub app_version: Option<String>,
    /// What the system says about it, such as the message of an exception.
    pub message: Option<String>,
    /// How long a freeze or a slow start took, or the processor time that a
    /// `Resources` report is about, in milliseconds. Android does not tell.
    pub duration_ms: Option<f64>,
    /// Where in the code it happened: Apple's call stacks as JSON, or Android's
    /// text. The names are not in there for a release build; see the
    /// module's page.
    pub stack: Option<String>,
}

/// What went wrong.
#[crosstive::enumeration]
pub enum DiagnosticKind {
    /// The app crashed.
    Crash,
    /// The app did not react to the user for a while. Android ended it for
    /// that.
    Hang,
    /// The system ended the app because it used too much memory.
    Memory,
    /// The app took very long to start.
    SlowStart,
    /// The app used too much of the processor, or on Android of something else
    /// that `message` names.
    Resources,
    /// The app wrote too much to the storage.
    DiskWrites,
}

/// Why a Diagnostics operation failed.
#[crosstive::error]
pub enum DiagnosticsError {
    /// This device does not tell.
    Unavailable,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
