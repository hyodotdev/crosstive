//! Spec of the Controls module: declarations only.

/// The system's own controls as views: a slider, a segmented control, a
/// picker, and a menu. Implemented in Swift and Kotlin, and in TypeScript on
/// the web.
#[crosstive::module(name = "Controls", kind = "platform", platforms(android, ios, web))]
pub trait Controls {}

/// Chooses a number by dragging.
#[crosstive::view(name = "Slider", props = SliderProps)]
pub trait Slider {
    /// The user moves the thumb. Comes many times in one drag.
    #[crosstive::event]
    fn changed(&self) -> SliderValue;

    /// The user let go of the thumb.
    #[crosstive::event]
    fn finished(&self) -> SliderValue;
}

/// What a `Slider` shows.
#[crosstive::record]
pub struct SliderProps {
    /// Where the thumb is. While the user drags it, a new value waits.
    pub value: f64,
    /// The value at the start. `0.0` unless set.
    pub minimum: Option<f64>,
    /// The value at the end. `1.0` unless set.
    pub maximum: Option<f64>,
    /// The distance between two values. Every value unless set.
    pub step: Option<f64>,
    /// Color of the line before the thumb, as `#RRGGBB`. The system's unless
    /// set.
    pub color: Option<String>,
    /// Whether the user can move it. `true` unless set.
    pub enabled: Option<bool>,
    /// What a screen reader calls it, such as "Volume".
    pub label: Option<String>,
}

/// Where the user moved a `Slider`.
#[crosstive::record]
pub struct SliderValue {
    /// The value under the thumb.
    pub value: f64,
}

/// Chooses one of a few options that are all visible.
#[crosstive::view(name = "SegmentedControl", props = SegmentedControlProps)]
pub trait SegmentedControl {
    /// The user chose another option.
    #[crosstive::event]
    fn changed(&self) -> ControlChoice;
}

/// What a `SegmentedControl` shows.
#[crosstive::record]
pub struct SegmentedControlProps {
    /// The options, from first to last. Up to five fit a phone.
    pub options: Vec<ControlOption>,
    /// The `id` of the option that is on. None unless set. The view shows what
    /// the app passes: pass the `id` that `changed` reports.
    pub selected: Option<String>,
    /// Color of the option that is on, as `#RRGGBB`. The system's unless set.
    pub color: Option<String>,
    /// Whether the user can change it. `true` unless set.
    pub enabled: Option<bool>,
}

/// Chooses one of many options.
#[crosstive::view(name = "Picker", props = PickerProps)]
pub trait Picker {
    /// The user chose another option.
    #[crosstive::event]
    fn changed(&self) -> ControlChoice;
}

/// What a `Picker` shows.
#[crosstive::record]
pub struct PickerProps {
    /// The options, from first to last.
    pub options: Vec<ControlOption>,
    /// The `id` of the option that is on. None unless set. The view shows what
    /// the app passes: pass the `id` that `changed` reports.
    pub selected: Option<String>,
    /// Text while no option is on.
    pub placeholder: Option<String>,
    /// How iOS draws it. `Menu` unless set.
    pub display_ios: Option<PickerDisplay>,
    /// Whether the user can change it. `true` unless set.
    pub enabled: Option<bool>,
    /// What a screen reader calls it, such as "Country".
    pub label: Option<String>,
}

/// How iOS draws a `Picker`.
#[crosstive::enumeration]
pub enum PickerDisplay {
    /// The option that is on, which opens a list when touched.
    Menu,
    /// A wheel the user spins.
    Wheel,
}

/// One option of a `SegmentedControl` or a `Picker`.
#[crosstive::record]
pub struct ControlOption {
    /// Your name for the option.
    pub id: String,
    /// The text the user sees.
    pub title: String,
}

/// The option the user chose.
#[crosstive::record]
pub struct ControlChoice {
    /// The `id` of the option.
    pub id: String,
}

/// Opens a menu where the user touches it. It is invisible and has no
/// children: lay it over the content that opens the menu.
#[crosstive::view(name = "MenuArea", props = MenuAreaProps)]
pub trait MenuArea {
    /// The user chose an item.
    #[crosstive::event]
    fn chosen(&self) -> ControlChoice;
}

/// The menu of a `MenuArea`.
#[crosstive::record]
pub struct MenuAreaProps {
    /// The items, from first to last.
    pub items: Vec<MenuItem>,
    /// Text above the items.
    pub title: Option<String>,
    /// Whether a long press opens the menu, and not a tap. `false` unless set.
    pub long_press: Option<bool>,
    /// What a screen reader calls it, such as "More".
    pub label: Option<String>,
}

/// One item of a menu.
#[crosstive::record]
pub struct MenuItem {
    /// Your name for the item.
    pub id: String,
    /// The text the user sees.
    pub title: String,
    /// The name of an SF Symbol beside the title, on iOS.
    pub symbol_ios: Option<String>,
    /// Whether the item has a check mark. `false` unless set.
    pub checked: Option<bool>,
    /// Whether the item deletes something, which iOS and browsers show in
    /// red. `false` unless set.
    pub destructive: Option<bool>,
    /// Whether the user can choose it. `true` unless set.
    pub enabled: Option<bool>,
}
