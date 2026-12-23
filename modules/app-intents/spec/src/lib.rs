//! Spec of the AppIntents module: declarations only.

use std::collections::HashMap;

/// Lets people ask for what your app does in Siri, Spotlight, the Shortcuts
/// app, and on the Action button. The app lists its intents under `appIntents`
/// in `crosstive.json`, and JavaScript answers them, also while the app is
/// closed. Implemented in Swift with App Intents.
#[crosstive::module(name = "AppIntents", kind = "platform", platforms(ios))]
pub trait AppIntents {
    /// Whether the device has App Intents: iOS 16 or newer.
    fn is_available(&self) -> bool;

    /// Sets what the user may choose for the parameters of the type `choice`
    /// that name this list. It replaces the list, which stays until the next
    /// call, also while the app is closed.
    async fn set_choices(
        &self,
        list: String,
        choices: Vec<IntentChoice>,
    ) -> Result<(), AppIntentsError>;

    /// Someone asked for an intent. The first listener also gets those from
    /// before it listened, such as the one that started the app.
    ///
    /// An intent that does not open the app waits for `answer` or `refuse`,
    /// for up to 25 seconds.
    #[crosstive::event]
    fn asked(&self) -> AskedIntent;

    /// Ends an intent. Siri says `text`, and a shortcut goes on with it. Does
    /// nothing for one that is over, or that opened the app.
    async fn answer(&self, id: String, text: String);

    /// Ends an intent that did not work. Siri says `reason`, and a shortcut
    /// stops there.
    async fn refuse(&self, id: String, reason: String);

    /// Tells the system that the user did this in the app, with the values of
    /// the intent's parameters by name. It learns from that, and suggests the
    /// intent where the user looks next time.
    async fn donate(
        &self,
        intent: String,
        values: Option<HashMap<String, crosstive::Json>>,
    ) -> Result<(), AppIntentsError>;

    /// Forgets what `donate` told of an intent, or of all when it is missing,
    /// such as when the user signs out.
    async fn forget_donations(&self, intent: Option<String>) -> Result<(), AppIntentsError>;
}

/// Something the user may choose.
#[crosstive::record]
pub struct IntentChoice {
    /// Your name for it, which `asked` returns.
    pub id: String,
    /// What the user reads and says.
    pub title: String,
    /// A second line.
    pub subtitle: Option<String>,
    /// Other words people say for it.
    pub synonyms: Option<Vec<String>>,
    /// The name of an SF Symbol beside it, such as `"cup.and.saucer"`.
    pub symbol: Option<String>,
}

/// What someone asked for.
#[crosstive::record]
pub struct AskedIntent {
    /// Names this one time, for `answer` and `refuse`.
    pub id: String,
    /// The `name` of the intent in `crosstive.json`.
    pub intent: String,
    /// The values by the names of the parameters: a text, a number, a
    /// `boolean`, the `id` of a choice, or for a date the milliseconds since
    /// 1970. An optional one that nobody gave is missing.
    pub values: HashMap<String, crosstive::Json>,
}

/// Why an AppIntents operation failed.
#[crosstive::error]
pub enum AppIntentsError {
    /// The device is older than iOS 16.
    Unsupported,
    /// `crosstive.json` has no intent or list with this name, or the app was
    /// not built since it does.
    NotFound,
    /// A value does not fit.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
