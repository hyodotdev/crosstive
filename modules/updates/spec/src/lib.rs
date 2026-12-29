//! Spec of the Updates module: declarations only.

/// New JavaScript and images for an app people already have, without a store
/// release. `npx crosstive updates export` writes and signs them, any web host
/// serves them, and this module gets them, checks them, and runs them. An
/// update that fails to start is taken back. Implemented in Swift and Kotlin.
#[crosstive::module(name = "Updates", kind = "platform", platforms(android, ios, tvos))]
pub trait Updates {
    /// The JavaScript that runs now.
    fn running(&self) -> RunningUpdate;

    /// Asks the host for an update this app can run. `None` when it already
    /// runs the newest one, and in a debug build, which runs no updates.
    async fn check(&self) -> Result<Option<Update>, UpdatesError>;

    /// Gets the newest update, which runs from the next start of the app or
    /// `reload`. `None` when the app already runs it, and in a debug build.
    /// Files the app has are not downloaded again.
    async fn download(&self) -> Result<Option<Update>, UpdatesError>;

    /// Starts JavaScript again, with the downloaded update if there is one.
    /// What the screens show and hold in memory is lost.
    async fn reload(&self);

    /// Follows another channel from now on, such as `beta` for testers. `None`
    /// goes back to the one in `crosstive.json`. The update of the old channel
    /// runs until the next start or `reload`.
    async fn set_channel(&self, channel: Option<String>) -> Result<(), UpdatesError>;

    /// How far a download is, also one that the app started by itself.
    #[crosstive::event]
    fn progressed(&self) -> UpdateProgress;

    /// An update is ready to run, also one that the app got by itself. One
    /// that came before anyone listens is not sent again; `check` has it.
    #[crosstive::event]
    fn downloaded(&self) -> Update;
}

/// Where the running JavaScript came from.
#[crosstive::enumeration]
pub enum UpdateSource {
    /// It is the one in the installed app.
    BuiltIn,
    /// It is an update.
    Update,
    /// Metro serves it to a debug build, which runs no updates.
    Development,
}

/// What runs now, for a screen about the app or a crash report.
#[crosstive::record]
pub struct RunningUpdate {
    /// Where it came from.
    pub source: UpdateSource,
    /// The running update. Missing for the JavaScript in the app.
    pub update: Option<Update>,
    /// The channel the app follows. Missing without `updates` in `crosstive.json`.
    pub channel: Option<String>,
    /// Names the native code of the app. An update runs only on the native
    /// code it was made for. Missing without `updates` in `crosstive.json`.
    pub runtime: Option<String>,
    /// The last update that failed to start here. It does not run again.
    pub failed_id: Option<String>,
}

/// JavaScript and images from `npx crosstive updates export`.
#[crosstive::record]
pub struct Update {
    /// Names it. No other export has the same.
    pub id: String,
    /// When it was made, in milliseconds since 1970.
    pub created_at: f64,
    /// The text of `--message`.
    pub message: Option<String>,
    /// The size of all its files, of which the app gets only those it lacks.
    pub size: f64,
    /// It goes back to the JavaScript in the app: `updates export --built-in`.
    pub built_in: bool,
    /// It is on the device: it runs now, or from the next start.
    pub downloaded: bool,
}

/// How far a download is.
#[crosstive::record]
pub struct UpdateProgress {
    /// What came so far.
    pub bytes: f64,
    /// What has to be downloaded, without the files the app already has.
    pub total: f64,
}

/// Errors of the Updates module.
#[crosstive::error]
pub enum UpdatesError {
    /// `crosstive.json` has no `updates` in this build.
    NotConfigured,
    /// The channel's name has something other than letters, digits, `-`, and
    /// `_`, or more than 64 characters.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The host did not answer, or not with the file.
    Network {
        /// The address, and the status or what went wrong.
        message: String,
    },
    /// An update is not signed with the app's key, or a file differs from
    /// what was signed. Nothing of it runs.
    Untrusted {
        /// Which part it was.
        message: String,
    },
    /// The device could not store the update.
    Failed {
        /// What the system reported.
        message: String,
    },
}
