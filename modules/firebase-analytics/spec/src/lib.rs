//! Spec of the FirebaseAnalytics module: declarations only.

use std::collections::HashMap;

/// Records what users do in Google Analytics for Firebase. Implemented in
/// Swift and Kotlin with the Firebase SDK. It starts with the app, so the
/// first open is counted.
#[crosstive::module(name = "FirebaseAnalytics", kind = "platform", platforms(android, ios))]
pub trait FirebaseAnalytics {
    /// Records an event. `name` is up to 40 letters, digits, and
    /// underscores, starting with a letter. A parameter is text, a
    /// number, a boolean, which is sent as `1` or `0`, or, under `items`,
    /// a list of records for the store events.
    async fn log_event(
        &self,
        name: String,
        params: Option<HashMap<String, crosstive::Json>>,
    ) -> Result<(), FirebaseAnalyticsError>;

    /// Records that the user sees a screen. Call it when the route
    /// changes; the SDK's own screen tracking is off.
    async fn log_screen_view(
        &self,
        screen_name: String,
        screen_class: Option<String>,
    ) -> Result<(), FirebaseAnalyticsError>;

    /// Sets the id of the signed-in user, or clears it with `None`. It
    /// must not be something that names the person, such as an email.
    async fn set_user_id(&self, id: Option<String>) -> Result<(), FirebaseAnalyticsError>;

    /// Sets properties of the user that every later event carries. A
    /// `None` value clears one. A name is up to 24 characters and a value
    /// up to 36.
    async fn set_user_properties(
        &self,
        properties: HashMap<String, Option<String>>,
    ) -> Result<(), FirebaseAnalyticsError>;

    /// Sets parameters every later event carries. They are kept across
    /// starts. A `null` value clears one.
    async fn set_default_event_params(
        &self,
        params: HashMap<String, crosstive::Json>,
    ) -> Result<(), FirebaseAnalyticsError>;

    /// Sets how long the app may stay away before a new session starts,
    /// in milliseconds. 30 minutes unless set.
    async fn set_session_timeout(&self, timeout_ms: f64) -> Result<(), FirebaseAnalyticsError>;

    /// Turns collection on or off. The choice is kept across starts.
    async fn set_collection_enabled(&self, enabled: bool) -> Result<(), FirebaseAnalyticsError>;

    /// Tells Google what the user consented to. A field left out keeps
    /// its state.
    async fn set_consent(&self, consent: AnalyticsConsent) -> Result<(), FirebaseAnalyticsError>;

    /// The id Analytics gave this install, or `None` while analytics
    /// storage is denied.
    async fn app_instance_id(&self) -> Result<Option<String>, FirebaseAnalyticsError>;

    /// The id of the current session, or `None` while there is none.
    async fn session_id(&self) -> Result<Option<f64>, FirebaseAnalyticsError>;

    /// Clears everything Analytics holds on the device and makes a new
    /// app instance id.
    async fn reset(&self) -> Result<(), FirebaseAnalyticsError>;
}

/// What the user consented to, under Google's Consent Mode.
#[crosstive::record]
pub struct AnalyticsConsent {
    /// Storing analytics data, such as the app instance id.
    pub analytics_storage: Option<bool>,
    /// Storing advertising data, such as the advertising id.
    pub ad_storage: Option<bool>,
    /// Sending user data to Google for advertising.
    pub ad_user_data: Option<bool>,
    /// Personalized advertising.
    pub ad_personalization: Option<bool>,
}

/// Why a FirebaseAnalytics operation failed.
#[crosstive::error]
pub enum FirebaseAnalyticsError {
    /// The app sets no Firebase keys.
    NotConfigured,
    /// A name or a value is not one Analytics accepts, which would drop
    /// the event without a word.
    InvalidInput {
        /// What is wrong.
        message: String,
    },
    /// The SDK reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
