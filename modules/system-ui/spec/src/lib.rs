//! Spec of the SystemUi module: declarations only.

/// What the system draws behind and around the app. Implemented in Swift and
/// Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "SystemUi", kind = "platform")]
pub trait SystemUi {
    /// Sets the color behind the app's first view, which shows while the
    /// keyboard moves or the device rotates, and on the web where the page
    /// scrolls past its end. `color` is `#RRGGBB`.
    fn set_background_color(&self, color: String) -> Result<(), SystemUiError>;
}

/// Why a SystemUi operation failed.
#[crosstive::error]
pub enum SystemUiError {
    /// The color is not `#RRGGBB`.
    InvalidColor,
}
