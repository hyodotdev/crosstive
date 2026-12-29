//! Spec of the Spotlight module: declarations only.

/// What is in your app, in the search of the iPhone and iPad. Implemented in
/// Swift with Core Spotlight.
#[crosstive::module(name = "Spotlight", kind = "platform", platforms(ios))]
pub trait Spotlight {
    /// Whether this device can search what apps add.
    fn is_available(&self) -> bool;

    /// Adds items, or replaces those with the same `id`. They stay after the
    /// app is closed.
    async fn set(&self, items: Vec<SearchItem>) -> Result<(), SpotlightError>;

    /// Removes items. Ones that are not there are fine.
    async fn remove(&self, ids: Vec<String>) -> Result<(), SpotlightError>;

    /// Removes every item of a group, and of the groups below it: `notes`
    /// also removes `notes.work`. It returns when iOS has the request; the
    /// items leave the search shortly after.
    async fn remove_group(&self, group: String) -> Result<(), SpotlightError>;

    /// Removes every item of the app, such as when the user signs out. It
    /// returns when iOS has the request, as `remove_group` does.
    async fn clear(&self) -> Result<(), SpotlightError>;

    /// The user chose an item. The first listener also receives the one that
    /// started the app.
    #[crosstive::event]
    fn opened(&self) -> OpenedItem;

    /// The user wants to go on searching in the app. The first listener also
    /// receives the search that started the app.
    #[crosstive::event]
    fn searched(&self) -> SearchedText;
}

/// Something people can find.
#[crosstive::record]
pub struct SearchItem {
    /// Names the item in `opened`.
    pub id: String,
    /// The first line.
    pub title: String,
    /// The text below it, which is searched too.
    pub text: Option<String>,
    /// Other words that find it.
    pub keywords: Option<Vec<String>>,
    /// A small picture beside it: a file of the app or a web address.
    pub image_uri: Option<String>,
    /// The group it belongs to, for `remove_group`. A dot starts a group
    /// below another: `notes.work`.
    pub group: Option<String>,
    /// When it goes away on its own, in milliseconds since 1970. Unset, it
    /// stays until you remove it.
    pub expires_at: Option<f64>,
}

/// An item the user chose.
#[crosstive::record]
pub struct OpenedItem {
    /// The `id` it was added with.
    pub id: String,
}

/// A search the user wants to go on with.
#[crosstive::record]
pub struct SearchedText {
    /// What the user typed.
    pub text: String,
}

/// Why the search could not be changed.
#[crosstive::error]
pub enum SpotlightError {
    /// This device has no search for apps.
    Unavailable,
    /// An item has no `id` or no `title`.
    InvalidInput {
        /// What is wrong with it.
        message: String,
    },
    /// The picture of an item could not be read.
    Unreadable {
        /// Which one, and why.
        message: String,
    },
    /// The app has added as much as the system takes.
    TooMany,
    /// The system refused.
    Failed {
        /// What it says.
        message: String,
    },
}
