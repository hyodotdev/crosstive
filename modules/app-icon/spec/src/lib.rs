//! Spec of the AppIcon module: declarations only.

/// Changes the app's icon to another one that came with the app. Implemented
/// in Swift and Kotlin.
#[crosstive::module(name = "AppIcon", kind = "platform", platforms(android, ios))]
pub trait AppIcon {
    /// The names under `alternateIcons` in `crosstive.json`.
    fn names(&self) -> Vec<String>;

    /// The name of the icon in use, or `null` for the app's usual one.
    async fn current(&self) -> Option<String>;

    /// Changes the icon, or brings the usual one back with `null`. iOS tells
    /// the user. Android changes it when the user leaves the app.
    async fn set(&self, name: Option<String>) -> Result<(), AppIconError>;
}

/// Why the icon could not be changed.
#[crosstive::error]
pub enum AppIconError {
    /// The app came with no icon of this name.
    NotFound,
    /// The app is not on screen.
    NotVisible,
    /// The system reported a failure.
    Failed {
        /// What the system reported.
        message: String,
    },
}
