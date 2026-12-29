//! Spec of the QuickActions module: declarations only.

use std::collections::HashMap;

/// The actions that a long press on the app's icon shows. Implemented in
/// Swift and Kotlin.
#[crosstive::module(name = "QuickActions", kind = "platform", platforms(android, ios))]
pub trait QuickActions {
    /// Replaces the actions. They stay until the next call, also while the
    /// app is closed. Home screens show about four, the first ones first.
    async fn set(&self, actions: Vec<QuickAction>) -> Result<(), QuickActionsError>;

    /// The user chose an action. The first listener also receives the one
    /// that started the app.
    #[crosstive::event]
    fn chosen(&self) -> ChosenAction;
}

/// An action on the app's icon.
#[crosstive::record]
pub struct QuickAction {
    /// Names the action in `chosen`.
    pub id: String,
    /// What the user reads.
    pub title: String,
    /// A second line. Android shows it after the title where there is room.
    pub subtitle: Option<String>,
    /// The name of an SF Symbol, such as `"square.and.pencil"`.
    pub symbol_ios: Option<String>,
    /// The URI of a picture, such as
    /// `Image.resolveAssetSource(require("./new.png")).uri`.
    pub image_uri_android: Option<String>,
    /// Values of your own that `chosen` gives back.
    pub data: Option<HashMap<String, String>>,
}

/// An action the user chose.
#[crosstive::record]
pub struct ChosenAction {
    /// The `id` it was set with.
    pub id: String,
    /// The `data` it was set with.
    pub data: HashMap<String, String>,
}

/// Why the actions could not be set.
#[crosstive::error]
pub enum QuickActionsError {
    /// The system takes no more than `limit` actions.
    TooMany {
        /// How many it takes.
        limit: u32,
    },
    /// `image_uri_android` is not a picture the app can read.
    Unreadable,
    /// An `id` or a `title` is empty.
    InvalidInput {
        /// Which one.
        message: String,
    },
    /// The system refused, such as when the app sets them too often in the
    /// background.
    Failed {
        /// What it reported.
        message: String,
    },
}
