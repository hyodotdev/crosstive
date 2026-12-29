//! Spec of the Intents module: declarations only.

use std::collections::HashMap;

/// Opens screens of the system and of other apps on Android, and returns
/// what they answer. Implemented in Kotlin.
#[crosstive::module(name = "Intents", kind = "platform", platforms(android))]
pub trait Intents {
    /// Opens the screen that an intent describes, and returns its answer
    /// when the user is back.
    async fn start(&self, intent: Intent) -> Result<IntentResult, IntentsError>;

    /// Opens another app at its first screen, or where the user left it.
    async fn open_app(&self, package_name: String) -> Result<(), IntentsError>;
}

/// What to open. Android's documentation names what each screen takes.
#[crosstive::record]
pub struct Intent {
    /// What to do, such as `"android.settings.WIFI_SETTINGS"`.
    /// `"android.intent.action.VIEW"` unless set.
    pub action: Option<String>,
    /// What to do it with: a URI such as `"geo:37.57,126.98"`. The other app
    /// may read a `file://` or `content://` one.
    pub data: Option<String>,
    /// The type of the data, such as `"application/pdf"`. Found out for a file
    /// unless set.
    pub mime_type: Option<String>,
    /// The app that has to open it, such as `"com.google.android.apps.maps"`.
    /// Android chooses unless set.
    pub package_name: Option<String>,
    /// The full name of the screen's class in that app. Without
    /// `package_name` the call fails with `InvalidInput`.
    pub class_name: Option<String>,
    /// Further categories, such as `"android.intent.category.HOME"`.
    pub categories: Option<Vec<String>>,
    /// More values, by their full names. A whole number goes as an `int`, or
    /// as a `long` when it is too large for one, and a list of texts as a
    /// `String[]`. A list of numbers goes as an `ArrayList<Integer>`, a `long[]`,
    /// or a `double[]`. Any other list fails with `InvalidInput`.
    pub extras: Option<HashMap<String, crosstive::Json>>,
    /// Flags of `android.content.Intent`, added up. With `0x10000000`, a new
    /// task, there is no answer to wait for.
    pub flags: Option<u32>,
}

/// What a screen answers.
#[crosstive::record]
pub struct IntentResult {
    /// Whether the screen reports success. Many report nothing, which is
    /// `false`.
    pub completed: bool,
    /// The result code: `-1` for success, `0` for none, or the screen's own.
    pub code: i32,
    /// The URI it returns.
    pub data: Option<String>,
    /// More values it returns. What JSON cannot hold is left out.
    pub extras: HashMap<String, crosstive::Json>,
}

/// Why an Intents operation failed.
#[crosstive::error]
pub enum IntentsError {
    /// No app opens this.
    Unavailable,
    /// The screen is not open to other apps, or needs a permission this app
    /// does not have.
    PermissionDenied {
        /// What Android reported.
        message: String,
    },
    /// The app is not on screen, or a screen that `start` opened still is.
    Busy,
    /// A value of the intent is wrong.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// `data` names a file that is not there or cannot be read.
    Unreadable,
}
