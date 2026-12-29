//! Spec of the Widgets module: declarations only.

/// Widgets on the Home Screen and the Lock Screen. The app names them under
/// `widgets` in `crosstive.json` and says here what they show; the system
/// draws them, also while the app is closed. Implemented in Swift and Kotlin.
#[crosstive::module(name = "Widgets", kind = "platform", platforms(android, ios))]
pub trait Widgets {
    /// Shows `faces` in every copy of a widget. They stay until the next call,
    /// also after a restart of the device.
    ///
    /// Of the faces that fit a copy's size, the one with the latest `from`
    /// that has come shows, and of two with the same one the later in the
    /// list. A face that names the size goes before one that names none.
    async fn show(&self, widget: String, faces: Vec<WidgetFace>) -> Result<(), WidgetsError>;

    /// Goes back to what a widget shows before the first `show`: its title.
    async fn clear(&self, widget: String) -> Result<(), WidgetsError>;

    /// The widgets the user has on their screens, one entry for each copy.
    async fn placed(&self) -> Result<Vec<PlacedWidget>, WidgetsError>;

    /// Asks the user to add a widget to the Home Screen. `false` where the
    /// launcher has no such question, as before Android 8. On iOS only the
    /// user adds one.
    #[crosstive::platforms(android)]
    async fn request_add_android(&self, widget: String) -> Result<bool, WidgetsError>;
}

/// The place a widget takes.
#[crosstive::enumeration]
pub enum WidgetSize {
    /// A square of the Home Screen.
    Small,
    /// As high as `Small`, and twice as wide.
    Medium,
    /// As wide as `Medium`, and twice as high.
    Large,
    /// Twice as wide as `Large`, on an iPad.
    ExtraLarge,
    /// A small circle on the Lock Screen of iOS.
    LockCircle,
    /// Up to three short lines on the Lock Screen of iOS.
    LockRectangle,
    /// One line above the clock on the Lock Screen of iOS.
    LockLine,
}

/// What a widget shows, from a time on, in some sizes or in all.
#[crosstive::record]
pub struct WidgetFace {
    /// The sizes it is for. Every size without a face of its own when missing.
    pub sizes: Option<Vec<WidgetSize>>,
    /// When it takes over, in milliseconds since 1970. At once when missing.
    pub from: Option<f64>,
    /// What it shows, from top to bottom.
    pub rows: Vec<WidgetRow>,
    /// `#RRGGBB` behind the rows. The system's color when missing.
    pub background: Option<String>,
    /// `background` while the device is in dark mode. `background` when missing.
    pub background_dark: Option<String>,
    /// A picture that fills the widget behind the rows, from a file or an
    /// `https` address.
    pub background_uri: Option<String>,
    /// The link that a tap opens the app with. The app just opens when missing.
    pub url: Option<String>,
}

/// Items beside each other.
#[crosstive::record]
pub struct WidgetRow {
    /// From left to right, or from right to left in a language that reads so.
    pub items: Vec<WidgetItem>,
    /// Where the items stand. `Start` when missing.
    pub align: Option<WidgetAlign>,
    /// Takes the height that is left, and stands in its middle. `false` when
    /// missing.
    pub fill: Option<bool>,
}

/// Where the items of a row stand.
#[crosstive::enumeration]
pub enum WidgetAlign {
    /// Where reading starts.
    Start,
    /// In the middle.
    Center,
    /// Where reading ends.
    End,
    /// The first at the start, the last at the end, with equal gaps.
    Apart,
}

/// One text, symbol, picture, time, or progress: set exactly one of `text`,
/// `symbol_ios`, `image_uri`, `until`, `since`, and `progress`, or `symbol_ios`
/// with `image_uri` for Android.
#[crosstive::record]
pub struct WidgetItem {
    /// A text.
    pub text: Option<String>,
    /// The name of one of Apple's SF Symbols, for iOS.
    pub symbol_ios: Option<String>,
    /// A picture, from a file or an `https` address. iOS shows `symbol_ios`
    /// instead when both are set.
    pub image_uri: Option<String>,
    /// Counts down to this time, in milliseconds since 1970, and stops at zero.
    pub until: Option<f64>,
    /// Counts up from this time, in milliseconds since 1970.
    pub since: Option<f64>,
    /// How much is done, from `0` to `1`: a bar as wide as the row allows.
    pub progress: Option<f64>,
    /// Draws `progress` as a ring. `false` when missing.
    pub ring: Option<bool>,
    /// The size of the letters, or the height of anything else, in points or
    /// dp. `15` for text, `24` for a symbol, `40` for a picture and a ring,
    /// and `6` for a bar when missing.
    pub size: Option<f64>,
    /// How thick the letters are. `Regular` when missing.
    pub weight: Option<WidgetWeight>,
    /// `#RRGGBB`. The system's text color when missing, or its accent color
    /// for progress.
    pub color: Option<String>,
    /// `color` while the device is in dark mode. `color` when missing.
    pub color_dark: Option<String>,
    /// How many lines a text may take. `1` when missing.
    pub lines: Option<u32>,
    /// The link that a tap on this item opens the app with. iOS has it from
    /// `Medium` on; in smaller sizes the tap is one on the widget.
    pub url: Option<String>,
}

/// How thick letters are.
#[crosstive::enumeration]
pub enum WidgetWeight {
    /// As normal text.
    Regular,
    /// Between the two.
    Medium,
    /// For what matters most.
    Bold,
}

/// A copy of a widget on one of the user's screens.
#[crosstive::record]
pub struct PlacedWidget {
    /// The widget's name.
    pub widget: String,
    /// The place it takes.
    pub size: WidgetSize,
}

/// Why a call failed.
#[crosstive::error]
pub enum WidgetsError {
    /// The system is too old: before iOS 16.
    Unavailable,
    /// `crosstive.json` lists no widget with this name, or the app was not
    /// built since.
    NotFound,
    /// The faces cannot be shown.
    InvalidInput {
        /// What is wrong with them.
        message: String,
    },
    /// A picture could not be read.
    Unreadable,
    /// The app is not on screen.
    Busy,
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
