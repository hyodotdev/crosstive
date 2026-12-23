//! Spec of the Foldable module: declarations only.

/// Tells how far a folding device is open and where its fold is. Implemented
/// in Swift and Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "Foldable", kind = "platform", platforms(android, ios, web))]
pub trait Foldable {
    /// How the device is folded now. `None` on a device that does not fold,
    /// and where the system cannot tell: before iOS 27.1, and in a browser
    /// while the device is flat.
    async fn state(&self) -> Option<FoldState>;

    /// The device was folded, opened, or bent, or the fold moved in the app's
    /// window because the window changed. It reports changes only: call
    /// `state` for how it is now.
    #[crosstive::event]
    fn changed(&self) -> FoldChange;
}

/// How a device is folded.
#[crosstive::record]
pub struct FoldState {
    /// How far it is open.
    pub posture: Posture,
    /// The angle between its two halves in whole degrees: 0 closed, 180 flat,
    /// more when it folds back. For effects that follow the hand: how often it
    /// changes is up to the system. `None` where the system tells only the
    /// posture: before Android 11, and on the web.
    pub angle: Option<u16>,
    /// Where the fold lies in the app's window. `None` while the window is not
    /// across it, as on the outer screen of a closed device.
    pub fold: Option<Fold>,
}

/// A change of the fold.
#[crosstive::record]
pub struct FoldChange {
    /// How the device is folded now, as `state` returns it.
    pub state: Option<FoldState>,
}

/// The fold in the app's window, in points from the window's top left corner.
#[crosstive::record]
pub struct Fold {
    /// Which way it runs.
    pub direction: FoldDirection,
    /// The distance of its left edge.
    pub x: f64,
    /// The distance of its top edge.
    pub y: f64,
    /// Its width. 0 for a vertical fold in one bending screen that hides
    /// nothing.
    pub width: f64,
    /// Its height. 0 for a horizontal fold in one bending screen that hides
    /// nothing.
    pub height: f64,
    /// Whether it parts the window: the device is bent, or has a gap there.
    /// Lay out both sides on their own then. A fold that parts nothing needs
    /// no other layout.
    pub parts_window: bool,
}

/// How far a folding device is open.
#[crosstive::enumeration]
pub enum Posture {
    /// Shut.
    Closed,
    /// Bent, as a book in the hands or a laptop on a table.
    HalfOpen,
    /// Open all the way.
    Flat,
}

/// Which way a fold runs in the window.
#[crosstive::enumeration]
pub enum FoldDirection {
    /// From top to bottom, with a half on the left and one on the right.
    Vertical,
    /// From left to right, with a half above and one below.
    Horizontal,
}
