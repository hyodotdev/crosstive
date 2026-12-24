//! Spec of the Symbols module: declarations only.

/// Draws Apple's SF Symbols. Implemented in Swift.
#[crosstive::module(name = "Symbols", kind = "platform", platforms(ios, tvos))]
pub trait Symbols {
    /// Whether this device has a symbol. Newer systems have more, and
    /// systems of other makers none.
    fn exists(&self, name: String) -> bool;
}

/// Draws one symbol in the middle of the view, which needs a size.
#[crosstive::view(name = "SymbolView", props = SymbolViewProps)]
pub trait SymbolView {}

/// What a `SymbolView` draws.
#[crosstive::record]
pub struct SymbolViewProps {
    /// The name from Apple's SF Symbols app, such as `"heart.fill"`.
    pub name: String,
    /// The height of the text it fits beside, in points. `24` unless set.
    pub size: Option<f32>,
    /// How thick its lines are. `Regular` unless set.
    pub weight: Option<SymbolWeight>,
    /// Its colors, as `#RRGGBB` or `#RRGGBBAA`: one, or one for each of up to
    /// three layers. The system's label color unless set.
    pub colors: Option<Vec<String>>,
    /// How the colors are used. `Monochrome` unless set.
    pub rendering: Option<SymbolRendering>,
    /// How much of a symbol with levels is filled, such as `"wifi"`, from
    /// `0.0` to `1.0`. From iOS 16 on.
    pub level: Option<f32>,
    /// A movement that goes on until it is unset. From iOS 17 on, and some
    /// from iOS 18 on.
    pub animation: Option<SymbolAnimation>,
}

/// How thick the lines of a symbol are.
#[crosstive::enumeration]
pub enum SymbolWeight {
    /// The thinnest.
    UltraLight,
    /// Thinner than `Light`.
    Thin,
    /// Thinner than `Regular`.
    Light,
    /// As normal text.
    Regular,
    /// A little thicker than `Regular`.
    Medium,
    /// Between `Medium` and `Bold`.
    Semibold,
    /// As bold text.
    Bold,
    /// Thicker than `Bold`.
    Heavy,
    /// The thickest.
    Black,
}

/// How the colors of a symbol are used.
#[crosstive::enumeration]
pub enum SymbolRendering {
    /// The first color for all layers.
    Monochrome,
    /// The first color, fainter for layers further back.
    Hierarchical,
    /// One color for each layer.
    Palette,
    /// The symbol's own colors, such as a yellow sun.
    Multicolor,
}

/// A movement of a symbol.
#[crosstive::enumeration]
pub enum SymbolAnimation {
    /// Fades in and out.
    Pulse,
    /// Its layers light up one after another.
    VariableColor,
    /// Grows and shrinks. From iOS 18 on.
    Breathe,
    /// Turns the part that can turn. From iOS 18 on.
    Rotate,
    /// Shakes. From iOS 18 on.
    Wiggle,
    /// Jumps. From iOS 18 on.
    Bounce,
}
