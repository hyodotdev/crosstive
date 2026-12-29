//! Spec of the BackgroundTasks module: declarations only.

/// Runs JavaScript from time to time while the app is closed or in the
/// background. Implemented in Swift with BackgroundTasks and in Kotlin with
/// WorkManager. The system chooses the moment. A browser has nothing like it
/// that every engine supports.
#[crosstive::module(name = "BackgroundTasks", kind = "platform", platforms(android, ios))]
pub trait BackgroundTasks {
    /// Whether the system may run the app in the background. The user can
    /// turn it off: Background App Refresh on iOS, and the app's battery use
    /// on Android. Nobody can be asked for it.
    async fn permission(&self) -> BackgroundTasksPermission;

    /// Runs the task `name` again and again, also after the app was closed or
    /// the device restarted. Call it at every start of the app: a task that is
    /// scheduled keeps its time, and one with other options changes. The first
    /// run is one interval from now.
    async fn schedule(
        &self,
        name: String,
        options: Option<TaskOptions>,
    ) -> Result<(), BackgroundTasksError>;

    /// Stops the task `name` from running again. Does nothing for a name that
    /// is not scheduled. On Android this ends a run in progress, which reports
    /// `expiring`; on iOS the run goes on.
    async fn cancel(&self, name: String);

    /// The names of the scheduled tasks, in alphabetical order.
    async fn scheduled(&self) -> Vec<String>;

    /// Runs a scheduled task now, once, for trying it out. Its next run stays
    /// where it is. Every call starts a run, also while another goes on.
    async fn run_now(&self, name: String) -> Result<(), BackgroundTasksError>;

    /// A run began, and the app does its work now. Listen in a file that
    /// `index.js` imports, not in a component: no screen exists in the
    /// background. A run from before the listener is reported to it.
    #[crosstive::event]
    fn started(&self) -> BackgroundRun;

    /// The system is about to end a run that is not finished. Stop, and keep
    /// what is done: the app may be paused seconds later.
    #[crosstive::event]
    fn expiring(&self) -> BackgroundRun;

    /// Ends a run, so the system can let the device sleep. Call it for every
    /// run, also after an error. An unknown id does nothing.
    fn finish(&self, id: String);
}

/// Whether the app may run in the background.
#[crosstive::enumeration]
pub enum BackgroundTasksPermission {
    /// It may.
    Granted,
    /// The user, or a rule of the device, turned it off.
    Denied,
}

/// How often a task runs, and when.
#[crosstive::record]
pub struct TaskOptions {
    /// The shortest time between two runs, in minutes: `15` or more, and
    /// `60` unless set. The system often waits longer.
    pub every_minutes: Option<f64>,
    /// Whether to run only with a network connection. iOS keeps to it only
    /// together with `needs_charging`.
    pub needs_network: Option<bool>,
    /// Whether to run only while the device charges. On iOS such a run gets
    /// minutes in place of about 30 seconds.
    pub needs_charging: Option<bool>,
}

/// One run of a task.
#[crosstive::record]
pub struct BackgroundRun {
    /// What `finish` takes.
    pub id: String,
    /// The name the task was scheduled with.
    pub name: String,
}

/// Why a BackgroundTasks operation failed.
#[crosstive::error]
pub enum BackgroundTasksError {
    /// The name is empty, or `every_minutes` is under `15`.
    InvalidInput {
        /// Which one, and what it may be.
        message: String,
    },
    /// No task of this name is scheduled.
    NotFound,
    /// The system refused the task.
    Failed {
        /// What it reported.
        message: String,
    },
}
