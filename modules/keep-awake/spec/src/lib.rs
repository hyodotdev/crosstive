//! Spec of the KeepAwake module: declarations only.

/// Keeps the screen from dimming and locking while the app is in front.
/// Implemented in Swift and Kotlin, and in TypeScript on the web with the
/// Screen Wake Lock API.
#[crosstive::module(
    name = "KeepAwake",
    kind = "platform",
    platforms(android, ios, tvos, web)
)]
pub trait KeepAwake {
    /// Keeps the screen on until `deactivate` is called with the same tag.
    /// The screen stays on while any tag is active, so two screens of an app
    /// do not turn each other's off. Activating a tag twice counts once.
    async fn activate(&self, tag: String) -> Result<(), KeepAwakeError>;

    /// Stops keeping the screen on for the tag. Does nothing for a tag that
    /// is not active.
    async fn deactivate(&self, tag: String) -> Result<(), KeepAwakeError>;

    /// The tags that are active, in the order they were activated.
    async fn active_tags(&self) -> Vec<String>;
}

/// Why a KeepAwake operation failed.
#[crosstive::error]
pub enum KeepAwakeError {
    /// The browser has no Screen Wake Lock API, or refused, such as when the
    /// device saves power. Only on the web.
    Unavailable,
    /// The page is hidden. Only on the web.
    Busy,
}
