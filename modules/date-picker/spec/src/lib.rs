//! Spec of the DatePicker module: declarations only.
//!
//! A value is text in the calendar the user sees, so no time zone moves
//! it: `2026-12-22` for a date, `14:30` for a time, and
//! `2026-12-22T14:30` for both.

/// Lets the user choose a date, a time, or both, with the system's
/// pickers. Implemented in Swift and Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "DatePicker", kind = "platform", platforms(android, ios, web))]
pub trait DatePicker {
    /// Shows a picker over the app and waits for the user. Returns the
    /// value they confirmed, or `None` when they cancelled. Android shows
    /// the system's dialog, iOS a sheet with wheels, and a browser its own
    /// picker.
    async fn pick(&self, options: PickOptions) -> Result<Option<String>, DatePickerError>;
}

/// A picker that sits in the screen. Android shows the calendar or the
/// clock, and iOS the style `display` names.
#[crosstive::view(name = "DatePickerView", props = DatePickerViewProps)]
pub trait DatePickerView {
    /// The user chose another value.
    #[crosstive::event]
    fn changed(&self) -> DateChange;
}

/// What `pick` shows.
#[crosstive::record]
pub struct PickOptions {
    /// What the user chooses. `Date` unless set. Android asks for the date
    /// and then the time for `DateTime`.
    pub mode: Option<DateMode>,
    /// The value shown first. Now unless set.
    pub value: Option<String>,
    /// The earliest value the user can choose.
    pub minimum: Option<String>,
    /// The latest value the user can choose.
    pub maximum: Option<String>,
    /// A BCP 47 language tag for the names and the order of the fields,
    /// such as `ko-KR`. The app's language unless set. A browser always
    /// uses its own.
    pub locale: Option<String>,
    /// Whether the clock has 24 hours. The user's setting unless set. A
    /// browser always follows its own setting.
    pub hour24: Option<bool>,
    /// Steps between minutes the user can choose: a divisor of 60 up to
    /// `30`, such as `5` or `15`. `1` unless set. Only iOS applies it;
    /// every platform rejects another value with `InvalidValue`.
    pub minute_interval: Option<u32>,
    /// Text above the picker. A browser shows none.
    pub title: Option<String>,
    /// Text of the button that confirms. The system's unless set, and always
    /// in a browser.
    pub confirm_text: Option<String>,
    /// Text of the button that cancels. The system's unless set, and always
    /// in a browser.
    pub cancel_text: Option<String>,
    /// Light or dark. The app's appearance unless set.
    pub appearance: Option<PickerAppearance>,
}

/// What a `DatePickerView` shows.
#[crosstive::record]
pub struct DatePickerViewProps {
    /// The value shown. The view shows what the app passes: pass the
    /// value `changed` reports to keep the user's choice.
    pub value: String,
    /// What the user chooses. `Date` unless set. Android has no view for
    /// `DateTime` and shows the date.
    pub mode: Option<DateMode>,
    /// How iOS draws the picker. `Wheels` unless set.
    pub display: Option<PickerDisplay>,
    /// The earliest value the user can choose.
    pub minimum: Option<String>,
    /// The latest value the user can choose.
    pub maximum: Option<String>,
    /// A BCP 47 language tag, such as `ko-KR`. The app's language unless
    /// set. A browser always uses its own.
    pub locale: Option<String>,
    /// Whether the clock has 24 hours. The user's setting unless set. A
    /// browser always follows its own setting.
    pub hour24: Option<bool>,
    /// Steps between minutes, a divisor of 60 up to `30`. `1` unless set.
    /// Only iOS applies it.
    pub minute_interval: Option<u32>,
    /// Color of the chosen day and the controls, as `#RRGGBB`. iOS and the
    /// web.
    pub accent_color: Option<String>,
    /// Light or dark. The app's appearance unless set.
    pub appearance: Option<PickerAppearance>,
    /// Whether the user can change the value. `true` unless set.
    pub enabled: Option<bool>,
}

/// What a picker chooses.
#[crosstive::enumeration]
pub enum DateMode {
    /// A day: `2026-12-22`.
    Date,
    /// A time of day: `14:30`.
    Time,
    /// A day and a time: `2026-12-22T14:30`.
    DateTime,
}

/// How iOS draws a picker in the screen.
#[crosstive::enumeration]
pub enum PickerDisplay {
    /// Wheels the user spins.
    Wheels,
    /// A calendar, and a clock field beside it.
    Inline,
    /// A small label that opens the calendar when touched.
    Compact,
}

/// Light or dark.
#[crosstive::enumeration]
pub enum PickerAppearance {
    /// Dark text on a light background.
    Light,
    /// Light text on a dark background.
    Dark,
}

/// A value the user chose.
#[crosstive::record]
pub struct DateChange {
    /// The value, in the form of the picker's mode.
    pub value: String,
}

/// Why a DatePicker operation failed.
#[crosstive::error]
pub enum DatePickerError {
    /// The app is not on screen, or a picker is already open.
    Busy,
    /// The browser opens a picker only from the user's tap or key press,
    /// and `pick` was called outside one.
    NotAllowed,
    /// A value is not in the form of its mode, `minimum` is after
    /// `maximum`, or `minute_interval` is not a divisor of 60 up to `30`.
    InvalidValue {
        /// Which value, and why.
        message: String,
    },
}
