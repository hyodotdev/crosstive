//! Generator fixture: a platform module that declares a view.

/// Draws colored boxes. It has no members: everything it offers is a view.
#[crosstive::module(name = "Swatches", kind = "platform")]
pub trait Swatches {}

/// A colored box with a label.
#[crosstive::view(name = "Swatch", props = SwatchProps)]
pub trait Swatch {
    /// Blinks the box `times` times, then emits `flashed`.
    fn flash(&self, times: u32);

    /// The box was pressed.
    #[crosstive::event]
    fn pressed(&self) -> SwatchPress;

    /// A flash started.
    #[crosstive::event]
    fn started(&self);

    /// A flash ended.
    #[crosstive::event]
    fn flashed(&self) -> SwatchReport;
}

/// What a swatch shows.
#[crosstive::record]
pub struct SwatchProps {
    /// Text in the middle of the box.
    pub label: String,
    /// Radius of the box's corners, in points.
    pub corner_radius: f64,
    /// Smaller text under the label.
    pub note: Option<String>,
    /// Color of the box.
    pub tone: Tone,
}

/// The colors a swatch comes in.
#[crosstive::enumeration]
pub enum Tone {
    /// Orange.
    Warm,
    /// Blue.
    Cool,
}

/// A press on a swatch.
#[crosstive::record]
pub struct SwatchPress {
    /// Label of the pressed swatch.
    pub label: String,
}

/// What a swatch shows when a flash ends, as the native view holds it.
#[crosstive::record]
pub struct SwatchReport {
    /// The props the view was last given.
    pub props: SwatchProps,
    /// The `times` of the flash.
    pub times: u32,
    /// Width of the view, in points.
    pub width: f64,
    /// Height of the view, in points.
    pub height: f64,
}
