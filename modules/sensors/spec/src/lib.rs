//! Spec of the Sensors module: declarations only.
//!
//! Axes are those of the device held upright: `x` points right, `y` up,
//! and `z` out of the screen toward the user, on every platform.

/// Reads the motion sensors, the barometer, and the step counter. A sensor
/// runs only while something listens to its event. Implemented in Swift and
/// Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "Sensors", kind = "platform", platforms(android, ios, web))]
pub trait Sensors {
    /// Whether the device has a sensor and the platform offers it. A
    /// browser cannot tell until a reading arrives, and answers for its
    /// API.
    async fn is_available(&self, sensor: Sensor) -> bool;

    /// Asks the user where the platform wants permission, and returns the
    /// answer: `Granted` where it wants none. It wants one for the step
    /// counter on iOS and Android, for the barometer on iOS, and for every
    /// sensor in Safari, only from the user's tap. Once the answer is final it
    /// returns without asking. Android asks a second time after a refusal.
    #[crosstive::requires(
        ios = "NSMotionUsageDescription",
        android = "android.permission.ACTIVITY_RECOGNITION"
    )]
    async fn request_permission(&self, sensor: Sensor) -> Result<SensorPermission, SensorsError>;

    /// Whether the app may read the sensor, without asking. `Granted` where
    /// the platform wants no permission.
    async fn permission(&self, sensor: Sensor) -> Result<SensorPermission, SensorsError>;

    /// Sets how many milliseconds pass between two readings of a sensor,
    /// from `10`. `100` unless set. The system may send them more slowly,
    /// and a browser chooses its own pace, of which every reading that
    /// comes too early is left out. The steps and the proximity have no
    /// interval.
    fn set_interval(&self, sensor: Sensor, interval_ms: u32) -> Result<(), SensorsError>;

    /// Acceleration of the device with gravity, in units of gravity: a
    /// device flat on a table reads `z` = `-1`.
    #[crosstive::event]
    fn acceleration_changed(&self) -> Reading;

    /// Acceleration of the device without gravity, with the axes, signs, and
    /// units of `acceleration_changed`. A device at rest reads about `0`.
    #[crosstive::event]
    fn linear_acceleration_changed(&self) -> Reading;

    /// Speed of rotation around each axis, in radians per second.
    #[crosstive::event]
    fn rotation_changed(&self) -> Reading;

    /// Magnetic field, in microteslas.
    #[crosstive::event]
    #[crosstive::platforms(android, ios)]
    fn magnetic_field_changed(&self) -> Reading;

    /// How the device is held, from several sensors at once.
    #[crosstive::event]
    fn attitude_changed(&self) -> Attitude;

    /// Air pressure.
    #[crosstive::event]
    #[crosstive::platforms(android, ios)]
    fn pressure_changed(&self) -> Pressure;

    /// The user walked. Counts from when the event got its first listener.
    #[crosstive::event]
    #[crosstive::platforms(android, ios)]
    fn stepped(&self) -> Steps;

    /// The brightness of the light on the screen. iOS does not tell it.
    #[crosstive::event]
    #[crosstive::platforms(android)]
    fn light_changed_android(&self) -> Light;

    /// Something came close to the front of the device, such as an ear, or
    /// went away. Tells how it is now first. iOS turns the screen off while it
    /// is near, and Android leaves it on. iPads and many tablets cannot tell.
    #[crosstive::event]
    #[crosstive::platforms(android, ios)]
    fn proximity_changed(&self) -> Proximity;

    /// The steps between two moments of the last seven days, in
    /// milliseconds since 1970.
    #[crosstive::platforms(ios)]
    async fn steps_between_ios(&self, from: f64, to: f64) -> Result<u32, SensorsError>;
}

/// A sensor of the device.
#[crosstive::enumeration]
pub enum Sensor {
    /// Behind `acceleration_changed`.
    Accelerometer,
    /// Behind `linear_acceleration_changed`.
    LinearAcceleration,
    /// Behind `rotation_changed`.
    Gyroscope,
    /// Behind `magnetic_field_changed`. No browser has it.
    Magnetometer,
    /// Behind `attitude_changed`.
    Attitude,
    /// Behind `pressure_changed`. No browser has it.
    Barometer,
    /// Behind `stepped`. No browser has it.
    StepCounter,
    /// Behind `light_changed_android`. Android only.
    Light,
    /// Behind `proximity_changed`. No browser has it.
    Proximity,
}

/// Whether something is close to the front of the device.
#[crosstive::record]
pub struct Proximity {
    /// Whether it is, within a few centimeters.
    pub near: bool,
    /// When it changed, in milliseconds since 1970.
    pub at: f64,
}

/// Whether the app may read a sensor.
#[crosstive::enumeration]
pub enum SensorPermission {
    /// It may.
    Granted,
    /// The user said no.
    Denied,
    /// The app has not asked.
    NotAsked,
}

/// A value for each axis.
#[crosstive::record]
pub struct Reading {
    /// Along or around the axis to the right.
    pub x: f64,
    /// Along or around the axis to the top.
    pub y: f64,
    /// Along or around the axis out of the screen.
    pub z: f64,
    /// When it was read, in milliseconds since 1970.
    pub at: f64,
}

/// How the device is held, in radians.
#[crosstive::record]
pub struct Attitude {
    /// Around `x`, from `-π/2` to `π/2`: `0` flat on a table, `π/2`
    /// upright.
    pub pitch: f64,
    /// Around `y`, from `-π` to `π`: positive with the right side down.
    pub roll: f64,
    /// Around the axis that points up from the ground, from `-π` to `π`,
    /// counterclockwise. The platform picks which direction is `0` when
    /// the event gets its first listener, so compare two readings.
    pub yaw: f64,
    /// When it was read, in milliseconds since 1970.
    pub at: f64,
}

/// Air pressure at a moment.
#[crosstive::record]
pub struct Pressure {
    /// In hectopascals.
    pub hectopascals: f64,
    /// Meters the device rose since the event got its first listener.
    pub relative_altitude: f64,
    /// When it was read, in milliseconds since 1970.
    pub at: f64,
}

/// The light on the screen at a moment.
#[crosstive::record]
pub struct Light {
    /// In lux: about `1` under a full moon, `300` in an office, and more
    /// than `10000` in daylight.
    pub lux: f64,
    /// When it was read, in milliseconds since 1970.
    pub at: f64,
}

/// Steps the user took.
#[crosstive::record]
pub struct Steps {
    /// How many, since the event got its first listener, or since the user
    /// allowed counting if that was later.
    pub count: u32,
}

/// Why a Sensors operation failed.
#[crosstive::error]
pub enum SensorsError {
    /// This device or browser does not have the sensor. Use another one.
    Unavailable,
    /// The app may not read motion data. Allow it in the settings.
    PermissionDenied,
    /// The app is not on screen. Return to it, and try again.
    Busy,
    /// Use an interval of 10 milliseconds or more, and a start before the end.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// The sensor could not be read. Try again.
    Failed {
        /// What it reported.
        message: String,
    },
}
