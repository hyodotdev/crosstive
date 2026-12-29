//! Spec of the SystemUi module: declarations only.

/// What the system draws behind and around the app. Implemented in Swift and
/// Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "SystemUi", kind = "platform")]
pub trait SystemUi {
    /// Sets the color behind the app's first view, which shows while the
    /// keyboard moves or the device rotates, and on the web where the page
    /// scrolls past its end. `color` is `#RRGGBB`.
    fn set_background_color(&self, color: String) -> Result<(), SystemUiError>;

    /// Keeps the launch screen up after the first render, until
    /// `hide_launch_screen`. Call it outside of any component, so it runs
    /// before the first render. A page on the web has no launch screen, and
    /// nothing happens there.
    fn keep_launch_screen(&self);

    /// Shows the app after `keep_launch_screen`. Does nothing when the launch
    /// screen is gone.
    fn hide_launch_screen(&self);

    /// Hides Android's navigation bar, or shows it again. While it is hidden,
    /// a swipe from the edge shows it for a moment.
    #[crosstive::platforms(android)]
    fn set_navigation_bar_hidden_android(&self, hidden: bool);

    /// Sets whether the buttons or the handle of Android's navigation bar are
    /// drawn for a light or a dark app behind them. Android 8 and later.
    #[crosstive::platforms(android)]
    fn set_navigation_bar_style_android(&self, style: BarStyle);
}

/// What the navigation bar is drawn over.
#[crosstive::enumeration]
pub enum BarStyle {
    /// Dark buttons, for a light app.
    Light,
    /// Light buttons, for a dark app.
    Dark,
}

/// Why a SystemUi operation failed.
#[crosstive::error]
pub enum SystemUiError {
    /// The color is not `#RRGGBB`.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
}
