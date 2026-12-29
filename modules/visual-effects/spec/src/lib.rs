//! Spec of the VisualEffects module: declarations only.

/// Blurs what lies behind a part of the screen, and draws it as glass.
/// Implemented in Swift and Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "VisualEffects", kind = "platform")]
pub trait VisualEffects {
    /// Whether `GlassView` draws the system's Liquid Glass here: iOS and
    /// Apple TV from version 26. Elsewhere it draws a blur.
    fn is_glass_available(&self) -> bool;

    /// Whether the views blur what lies behind them here. `false` on
    /// Android 11 and older and in a browser without `backdrop-filter`,
    /// where they draw a denser color instead.
    fn is_blur_available(&self) -> bool;
}

/// Blurs what lies behind it. It has no children: lay it under the content
/// that goes on top.
#[crosstive::view(name = "BlurView", props = BlurViewProps)]
pub trait BlurView {}

/// Draws what lies behind it as the system's Liquid Glass, and as a blur
/// where the system has none. It has no children: lay it under the content
/// that goes on top.
#[crosstive::view(name = "GlassView", props = GlassViewProps)]
pub trait GlassView {}

/// Draws a gradient between the colors at the points of a grid, which bends
/// with the points. It has no children: lay it under the content that goes on
/// top.
#[crosstive::view(name = "MeshGradientView", props = MeshGradientViewProps)]
pub trait MeshGradientView {}

/// How a `BlurView` looks.
#[crosstive::record]
pub struct BlurViewProps {
    /// How strong the blur is, from `0.0` for none to `1.0`. `0.5` unless
    /// set.
    pub intensity: Option<f32>,
    /// The shade laid over the blur, which keeps text on it readable.
    /// `System` unless set.
    pub tint: Option<EffectTint>,
}

/// How a `GlassView` looks.
#[crosstive::record]
pub struct GlassViewProps {
    /// `Regular` unless set.
    pub variant: Option<GlassVariant>,
    /// A color for the glass, as `#RRGGBB` or `#RRGGBBAA`, for the one
    /// button that matters most.
    pub color: Option<String>,
    /// Whether the glass answers a touch by growing and shining, as a
    /// button does. `false` unless set. Only Liquid Glass does.
    pub interactive: Option<bool>,
    /// Light or dark glass. `System` unless set.
    pub tint: Option<EffectTint>,
}

/// How a `MeshGradientView` looks.
#[crosstive::record]
pub struct MeshGradientViewProps {
    /// How many colors are in a row of the grid, from `2`.
    pub columns: u32,
    /// The colors of the grid as `#RRGGBB` or `#RRGGBBAA`, row by row from the
    /// top left. At least two full rows; anything else draws nothing.
    pub colors: Vec<String>,
    /// Where each color is, in the same order. Evenly spread unless set.
    pub points: Option<Vec<MeshPoint>>,
    /// Milliseconds in which new colors and points of the same grid move in.
    /// They change at once unless set, on iOS 17 and older, and when the user
    /// asked for less motion.
    pub transition_ms: Option<u32>,
}

/// A place in a view.
#[crosstive::record]
pub struct MeshPoint {
    /// From `0.0`, the left edge, to `1.0`, the right edge.
    pub x: f32,
    /// From `0.0`, the top edge, to `1.0`, the bottom edge.
    pub y: f32,
}

/// A light or dark shade.
#[crosstive::enumeration]
pub enum EffectTint {
    /// As the app's appearance.
    System,
    /// Light, for dark text.
    Light,
    /// Dark, for light text.
    Dark,
}

/// A kind of glass.
#[crosstive::enumeration]
pub enum GlassVariant {
    /// Adapts to what lies behind it, so text on it stays readable.
    Regular,
    /// More transparent, for controls over photos and video.
    Clear,
}
