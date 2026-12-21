//! Generator fixture: a platform module that uses every supported type.

use std::collections::HashMap;

use crosstive::Json;

/// Echoes every supported type through Swift, Kotlin, and TypeScript
/// implementations.
#[crosstive::module(name = "Host", kind = "platform")]
pub trait Host {
    /// Does nothing and returns nothing.
    fn ping(&self);

    /// Returns `a + b`.
    fn add(&self, a: f64, b: f64) -> f64;

    /// Returns `value`.
    fn echo_bool(&self, value: bool) -> bool;

    /// Returns `value`.
    fn echo_i8(&self, value: i8) -> i8;

    /// Returns `value`.
    fn echo_i16(&self, value: i16) -> i16;

    /// Returns `value`.
    fn echo_i32(&self, value: i32) -> i32;

    /// Returns `value`.
    fn echo_i64(&self, value: i64) -> i64;

    /// Returns `value`.
    fn echo_u8(&self, value: u8) -> u8;

    /// Returns `value`.
    fn echo_u16(&self, value: u16) -> u16;

    /// Returns `value`.
    fn echo_u32(&self, value: u32) -> u32;

    /// Returns `value`.
    fn echo_u64(&self, value: u64) -> u64;

    /// Returns `value`.
    fn echo_f32(&self, value: f32) -> f32;

    /// Returns `value`.
    fn echo_string(&self, value: String) -> String;

    /// Returns `value` with every byte XORed with `key`.
    fn xor_bytes(&self, value: Vec<u8>, key: u8) -> Vec<u8>;

    /// Returns `value`.
    fn echo_option(&self, value: Option<String>) -> Option<String>;

    /// Returns `value`.
    fn echo_list(&self, value: Vec<i32>) -> Vec<i32>;

    /// Returns `value`.
    fn echo_map(&self, value: HashMap<String, f64>) -> HashMap<String, f64>;

    /// Returns `value`.
    fn echo_profile(&self, value: Profile) -> Profile;

    /// Returns `value`.
    fn echo_shape(&self, value: Shape) -> Shape;

    /// Returns `value`.
    fn echo_color(&self, value: Color) -> Color;

    /// Returns `value`.
    fn echo_json(&self, value: Json) -> Json;

    /// Returns `value`.
    fn echo_optional_json(&self, value: Option<Json>) -> Option<Json>;

    /// Returns `value`.
    fn echo_document(&self, value: Document) -> Document;

    /// Returns `{"nan": NaN, "list": [1, "two", null]}`, built by the
    /// implementation.
    fn sample_json(&self) -> Json;

    /// Fails with `NotReady` for `1` and `Rejected` for `2`, and returns any
    /// other `code`.
    fn fail(&self, code: i32) -> Result<i32, HostError>;

    /// Returns `a + b` after `delay_ms` milliseconds.
    async fn delayed_add(&self, a: f64, b: f64, delay_ms: u32) -> f64;

    /// Returns `value` from another thread.
    async fn delayed_profile(&self, value: Profile) -> Profile;

    /// Behaves like `fail`, from another thread.
    async fn fail_later(&self, code: i32) -> Result<i32, HostError>;

    /// Keeps `value` before it first waits, then waits a moment.
    async fn note(&self, value: u32);

    /// Returns the values `note` kept, in the order it kept them, and forgets
    /// them.
    fn take_notes(&self) -> Vec<u32>;

    /// Emits an increasing count every few milliseconds while a listener is
    /// subscribed.
    #[crosstive::event]
    fn tick(&self) -> Tick;

    /// Bundle identifier of the host app.
    #[crosstive::platforms(ios)]
    fn bundle_id_ios(&self) -> String;

    /// Android API level.
    #[crosstive::platforms(android)]
    fn sdk_int_android(&self) -> u32;

    /// Android API level, from another thread.
    #[crosstive::platforms(android)]
    async fn sdk_int_later_android(&self) -> u32;

    /// Throws an exception the spec does not describe.
    #[crosstive::platforms(android)]
    fn crash_android(&self);

    /// Returns whether the module was created when the app started, before
    /// JavaScript ran.
    #[crosstive::platforms(android, ios, tvos)]
    fn started_at_launch(&self) -> bool;

    /// The ID this build of the app got in the string resource the fixture
    /// names in `android.buildIds`.
    #[crosstive::platforms(android)]
    fn build_id_android(&self) -> String;

    /// Returns whether the device has a camera.
    #[crosstive::requires(
        ios = "NSCameraUsageDescription",
        android = "android.permission.CAMERA"
    )]
    fn has_camera(&self) -> bool;
}

/// A record that uses every compound type.
#[crosstive::record]
pub struct Profile {
    /// Display name.
    pub name: String,
    /// Age in years.
    pub age: u8,
    /// Any finite number.
    pub score: f64,
    /// A value above the safe integer range of a JavaScript number.
    pub id: u64,
    /// Zero or more labels.
    pub tags: Vec<String>,
    /// Optional binary data.
    pub avatar: Option<Vec<u8>>,
    /// Free-form string pairs.
    pub attributes: HashMap<String, String>,
    /// A nested enum with data.
    pub shape: Shape,
    /// An optional plain enum.
    pub favorite: Option<Color>,
    /// A list of nested records.
    pub path: Vec<Point>,
}

/// A point in two dimensions.
#[crosstive::record]
pub struct Point {
    /// Horizontal position.
    pub x: f64,
    /// Vertical position.
    pub y: f64,
}

/// Payload of the `tick` event.
#[crosstive::record]
pub struct Tick {
    /// Number of ticks since the first listener subscribed, starting at 1.
    pub count: u32,
    /// The count as text.
    pub label: String,
    /// `{"count": count, "odd": whether it is odd}`.
    pub detail: Json,
}

/// A record that holds JSON values.
#[crosstive::record]
pub struct Document {
    /// Any JSON value.
    pub body: Json,
    /// An optional JSON value.
    pub note: Option<Json>,
    /// A list of JSON values.
    pub items: Vec<Json>,
    /// JSON values by name.
    pub named: HashMap<String, Json>,
}

/// An enum whose variants carry data.
#[crosstive::enumeration]
pub enum Shape {
    /// A circle.
    Circle {
        /// Radius of the circle.
        radius: f64,
    },
    /// A rectangle.
    Rect {
        /// Width of the rectangle.
        width: f64,
        /// Height of the rectangle.
        height: f64,
    },
    /// No shape.
    Empty,
}

/// An enum without data.
#[crosstive::enumeration]
pub enum Color {
    /// Red.
    Red,
    /// Green.
    Green,
    /// Blue.
    Blue,
}

/// Errors the fixture returns on request.
#[crosstive::error]
pub enum HostError {
    /// The call was refused.
    Rejected {
        /// Why it was refused.
        reason: String,
        /// The code that was passed in.
        requested: i32,
    },
    /// The module is not ready.
    NotReady,
}
