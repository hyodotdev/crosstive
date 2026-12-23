//! Spec of the FirebaseRemoteConfig module: declarations only.

use std::collections::HashMap;

/// Reads values that you change in the Firebase console, such as a text, a
/// limit, or whether a feature is on, without a new version of the app.
/// Implemented in Swift and Kotlin with the Firebase SDK.
#[crosstive::module(
    name = "FirebaseRemoteConfig",
    kind = "platform",
    platforms(android, ios)
)]
pub trait FirebaseRemoteConfig {
    /// The value of a parameter as text, or `None` while the app has none, such
    /// as at the first start without a network. Text of the type JSON is for
    /// `JSON.parse`.
    fn text(&self, key: String) -> Option<String>;

    /// The value of a parameter as a number. `None` also when it is not one.
    fn number(&self, key: String) -> Option<f64>;

    /// Whether a parameter is on. `true`, `1`, `yes`, `y`, `t`, and `on` count
    /// as on, and `false`, `0`, `no`, `n`, `f`, and `off` as off. `None` also
    /// for any other text.
    fn boolean(&self, key: String) -> Option<bool>;

    /// Every parameter that has a value now, as text.
    fn all(&self) -> HashMap<String, String>;

    /// Gets the newest values and uses them from now on. Returns whether
    /// anything changed. Firebase is asked only when the values are older than
    /// `max_age_ms`, which is 12 hours when left out. `0` always asks, which
    /// is for development: Firebase refuses an app that asks too often.
    async fn refresh(&self, max_age_ms: Option<f64>) -> Result<bool, FirebaseRemoteConfigError>;

    /// Gets the newest values as `refresh` does, but keeps the ones in use, so
    /// that nothing changes under the user. `activate` puts them to use.
    async fn fetch(&self, max_age_ms: Option<f64>) -> Result<(), FirebaseRemoteConfigError>;

    /// Uses the values that `fetch` or an `updated` event brought. Returns
    /// whether anything changed.
    async fn activate(&self) -> Result<bool, FirebaseRemoteConfigError>;

    /// Someone published new values in the console, and the app has them.
    /// Call `activate` to use them. The app keeps a connection to Firebase
    /// open while anyone listens.
    #[crosstive::event]
    fn updated(&self) -> ConfigUpdate;
}

/// New values that wait for `activate`.
#[crosstive::record]
pub struct ConfigUpdate {
    /// The parameters that change.
    pub keys: Vec<String>,
}

/// Why a FirebaseRemoteConfig operation failed.
#[crosstive::error]
pub enum FirebaseRemoteConfigError {
    /// `crosstive.json` lacks the values of your Firebase project, or this
    /// platform has no Remote Config.
    NotConfigured,
    /// The app asked too often. The values it has stay in use.
    Throttled {
        /// When Firebase answers again, in milliseconds since 1970.
        retry_at_ms: Option<f64>,
    },
    /// Firebase could not be reached. The values the app has stay in use.
    Network {
        /// What the system reported.
        message: String,
    },
    /// Firebase reported another failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
