//! Spec of the Haptics module: declarations only.

/// Plays short taps and vibrations on the device. Implemented in Swift and
/// Kotlin, and in TypeScript on the web. A device without a vibration motor and
/// a browser that cannot vibrate play nothing.
#[crosstive::module(name = "Haptics", kind = "platform", platforms(android, ios, web))]
pub trait Haptics {
    /// Plays one tap, as when two things touch on screen.
    #[crosstive::requires(android = "android.permission.VIBRATE")]
    fn impact(&self, style: ImpactStyle);

    /// Plays the tick of a selection that changed.
    #[crosstive::requires(android = "android.permission.VIBRATE")]
    fn selection(&self);

    /// Plays the pattern of a task's outcome.
    #[crosstive::requires(android = "android.permission.VIBRATE")]
    fn notification(&self, outcome: Outcome);
}

/// How a tap feels.
#[crosstive::enumeration]
pub enum ImpactStyle {
    /// Between small, light things.
    Light,
    /// Between medium-sized things.
    Medium,
    /// Between large, heavy things.
    Heavy,
    /// Between soft things.
    Soft,
    /// Between hard things.
    Rigid,
}

/// How a task ended.
#[crosstive::enumeration]
pub enum Outcome {
    /// It succeeded.
    Success,
    /// It needs attention.
    Warning,
    /// It failed.
    Error,
}
