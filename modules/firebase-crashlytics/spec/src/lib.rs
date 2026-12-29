//! Spec of the FirebaseCrashlytics module: declarations only.

use std::collections::HashMap;

/// Reports crashes and errors to Firebase Crashlytics. Implemented in Swift
/// and Kotlin with Firebase's SDK, which starts with the app and catches
/// native crashes by itself. Reports are sent at the next start.
#[crosstive::module(
    name = "FirebaseCrashlytics",
    kind = "platform",
    platforms(android, ios)
)]
pub trait FirebaseCrashlytics {
    /// Reports an error with its JavaScript stack as a non-fatal issue. One
    /// that is `fatal` carries the key `fatal` with the value `true`.
    async fn record_error(&self, error: ReportedError) -> Result<(), FirebaseCrashlyticsError>;

    /// Adds a line to the log that the next report carries. Crashlytics
    /// keeps the newest 64 kB.
    fn log(&self, message: String);

    /// Sets the ID that reports carry, so a user's crashes can be found.
    /// `None` removes it. Do not use a name or an email address.
    async fn set_user_id(&self, id: Option<String>) -> Result<(), FirebaseCrashlyticsError>;

    /// Sets values that reports carry, up to 64 keys.
    async fn set_attributes(
        &self,
        attributes: HashMap<String, String>,
    ) -> Result<(), FirebaseCrashlyticsError>;

    /// Turns collection on or off for this and later starts, as after the
    /// user's consent. It is on unless the app turns it off in
    /// `crosstive.json`.
    async fn set_collection_enabled(&self, enabled: bool) -> Result<(), FirebaseCrashlyticsError>;

    /// Whether collection is on.
    async fn is_collection_enabled(&self) -> Result<bool, FirebaseCrashlyticsError>;

    /// Whether the app crashed the last time it ran.
    async fn did_crash_last_run(&self) -> Result<bool, FirebaseCrashlyticsError>;

    /// Whether reports wait on the device because collection is off.
    async fn has_unsent_reports(&self) -> Result<bool, FirebaseCrashlyticsError>;

    /// Sends the waiting reports once, while collection stays off.
    async fn send_unsent_reports(&self) -> Result<(), FirebaseCrashlyticsError>;

    /// Deletes the waiting reports.
    async fn remove_unsent_reports(&self) -> Result<(), FirebaseCrashlyticsError>;

    /// Crashes the app in native code, to test the setup.
    fn crash(&self);
}

/// An error to report.
#[crosstive::record]
pub struct ReportedError {
    /// The error's name, such as `TypeError`.
    pub name: String,
    /// The error's message.
    pub message: String,
    /// The error's `stack` text, as JavaScript gives it. The module reads
    /// the frames from it.
    pub stack: Option<String>,
    /// Whether the app cannot go on. `false` unless set.
    pub fatal: Option<bool>,
}

/// Why a FirebaseCrashlytics operation failed.
#[crosstive::error]
pub enum FirebaseCrashlyticsError {
    /// `crosstive.json` lacks the Firebase keys of the app.
    NotConfigured,
    /// Firebase reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
