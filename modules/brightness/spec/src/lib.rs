//! Spec of the Brightness module: declarations only.

/// Reads and sets how bright the screen is while the app is in front.
/// Implemented in Swift and Kotlin. It never changes the system's own
/// setting, so it needs no permission, and the screen returns to the user's
/// brightness when the app leaves.
#[crosstive::module(name = "Brightness", kind = "platform", platforms(android, ios))]
pub trait Brightness {
    /// The brightness of the screen now, from `0` to `1`.
    async fn brightness(&self) -> Result<f64, BrightnessError>;

    /// Sets the brightness of the screen, from `0` to `1`, as for a ticket's
    /// barcode. Values outside are clamped. It holds while the app is in
    /// front: the user's brightness is back while the app is not, and the
    /// set value returns with the app.
    async fn set_brightness(&self, value: f64) -> Result<(), BrightnessError>;

    /// Gives the brightness back to the system: the value the screen had
    /// before the first `set_brightness`.
    async fn restore(&self);

    /// The brightness of the screen changed, by the user, the system, or
    /// the app. It carries the new value from `0` to `1`.
    #[crosstive::event]
    fn changed(&self) -> BrightnessChange;
}

/// A new brightness.
#[crosstive::record]
pub struct BrightnessChange {
    /// The brightness, from `0` to `1`.
    pub brightness: f64,
}

/// Why a Brightness operation failed.
#[crosstive::error]
pub enum BrightnessError {
    /// The app is not on screen.
    Busy,
}
