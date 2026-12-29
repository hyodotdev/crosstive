//! Spec of the Device module.

/// Information about the device and its user-presence checks. Implemented in
/// Swift and Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "Device", kind = "platform")]
pub trait Device {
    /// Hardware model identifier, such as `iPhone16,1` or `Pixel 8`. On the
    /// web, what the browser tells of it: often only `iPhone` or `Macintosh`.
    fn model(&self) -> String;

    /// Name and version of the operating system.
    fn system(&self) -> SystemInfo;

    /// Whether the app runs in a simulator or an emulator, not on a device. A
    /// browser cannot tell and returns `false`.
    fn is_simulator(&self) -> bool;

    /// Identifier that is the same for every app from one vendor on this
    /// device, or nothing while the device is locked after a restart.
    #[crosstive::platforms(ios)]
    fn idfv_ios(&self) -> Option<String>;

    /// Android API level, such as `34`.
    #[crosstive::platforms(android)]
    fn sdk_int_android(&self) -> u32;

    /// Current battery level and charging state. An Apple TV has no battery: it
    /// has no level and is always connected to power.
    fn battery(&self) -> BatteryState;

    /// Emits when the battery level or the charging state changes.
    #[crosstive::event]
    #[crosstive::platforms(android, ios, web)]
    fn battery_changed(&self) -> BatteryState;

    /// Asks the user to confirm their presence with biometrics and returns
    /// whether they did. `reason` is shown in the system prompt.
    #[crosstive::requires(
        ios = "NSFaceIDUsageDescription",
        android = "android.permission.USE_BIOMETRIC"
    )]
    #[crosstive::platforms(android, ios)]
    async fn authenticate(&self, reason: String) -> Result<bool, DeviceError>;
}

/// Operating system name and version.
#[crosstive::record]
pub struct SystemInfo {
    /// `iOS`, `iPadOS`, `tvOS`, `Android`, or `Web`.
    pub name: String,
    /// Version string, such as `26.5` or `14`. On the web, the browser's
    /// user agent.
    pub version: String,
}

/// Battery level and charging state.
#[crosstive::record]
pub struct BatteryState {
    /// Charge from `0.0` to `1.0`, or nothing when the device does not
    /// report it.
    pub level: Option<f32>,
    /// Whether the device is connected to power. `false` also in a browser
    /// that does not report it, where `level` is `None`.
    pub charging: bool,
}

/// Why a Device operation failed.
#[crosstive::error]
pub enum DeviceError {
    /// The device has no biometric hardware, or it is disabled.
    Unavailable,
    /// No fingerprint or face is enrolled.
    NotEnrolled,
    /// `reason` is empty.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The system prompt could not be shown or failed.
    Failed {
        /// What the operating system reported.
        message: String,
    },
}
