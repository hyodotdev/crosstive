//! Spec of the InAppUpdates module: declarations only.

/// Updates the app from Google Play while it is in use. Implemented in
/// Kotlin. Only an app installed from Google Play can check for updates.
#[crosstive::module(name = "InAppUpdates", kind = "platform", platforms(android))]
pub trait InAppUpdates {
    /// Returns the newer version on Google Play, or nothing when the app is
    /// up to date.
    async fn check(&self) -> Result<Option<Update>, InAppUpdatesError>;

    /// Asks the user to update, and returns whether they agreed. A flow that
    /// Google Play does not allow for the update fails.
    async fn start(&self, flow: UpdateFlow) -> Result<bool, InAppUpdatesError>;

    /// Installs an update that has been downloaded, which restarts the app.
    async fn install(&self) -> Result<(), InAppUpdatesError>;

    /// Emits while an update that started with the flexible flow downloads,
    /// and when it is downloaded, cancelled, or failed.
    #[crosstive::event]
    fn progressed(&self) -> UpdateProgress;
}

/// A version of the app on Google Play that is newer than the installed one.
#[crosstive::record]
pub struct Update {
    /// How far the update is.
    pub state: UpdateState,
    /// Importance from `0` to `5`, set when the version was published.
    pub priority: u32,
    /// Whether Google Play allows the immediate flow.
    pub immediate_allowed: bool,
    /// Whether Google Play allows the flexible flow.
    pub flexible_allowed: bool,
}

/// How far an update is.
#[crosstive::enumeration]
pub enum UpdateState {
    /// It can start.
    Available,
    /// It downloads, after the flexible flow.
    Downloading,
    /// An immediate update was interrupted. Start the immediate flow again.
    Interrupted,
    /// It is ready to install.
    Downloaded,
}

/// How an update runs.
#[crosstive::enumeration]
pub enum UpdateFlow {
    /// Google Play covers the app until the update is installed.
    Immediate,
    /// The update downloads while the app stays in use.
    Flexible,
}

/// How far a flexible update is.
#[crosstive::record]
pub struct UpdateProgress {
    /// What it does.
    pub state: UpdateProgressState,
    /// Bytes downloaded so far.
    pub bytes: f64,
    /// Bytes to download. Nothing while Google Play does not tell.
    pub total: Option<f64>,
}

/// What a flexible update does.
#[crosstive::enumeration]
pub enum UpdateProgressState {
    /// It downloads, or waits to.
    Downloading,
    /// It is ready to install.
    Downloaded,
    /// The user cancelled it.
    Cancelled,
    /// It could not be downloaded or installed.
    Failed,
}

/// Why an InAppUpdates operation failed.
#[crosstive::error]
pub enum InAppUpdatesError {
    /// The app is not on screen, so the question cannot be shown.
    Busy,
    /// Google Play refused, for example because the app was not installed
    /// from it.
    Failed {
        /// What Google Play reported.
        message: String,
    },
}
