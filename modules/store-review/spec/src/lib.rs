//! Spec of the StoreReview module: declarations only.

/// Asks the user to rate the app with the store's own prompt, and opens the
/// app's store page. Implemented in Swift and Kotlin: StoreKit on iOS, and
/// the Play In-App Review API on Android.
#[crosstive::module(name = "StoreReview", kind = "platform", platforms(android, ios))]
pub trait StoreReview {
    /// Asks the store to show its rating prompt. The store decides whether
    /// it shows: it limits how often a user sees it, and neither store tells
    /// the app whether it showed or what the user did. So call it after a
    /// good moment in the app, never from a button.
    async fn request(&self) -> Result<(), StoreReviewError>;

    /// Opens the app's page in the store app, where a button can send the
    /// user. With `write_review` the App Store opens its review form; Google
    /// Play has none, so it opens the page.
    async fn open_store_page(&self, options: StorePageOptions) -> Result<(), StoreReviewError>;
}

/// Which page to open.
#[crosstive::record]
pub struct StorePageOptions {
    /// The app's numeric App Store ID, such as `"1234567890"`. iOS needs
    /// it: an app cannot read its own ID. Android uses the app's package
    /// name and ignores it.
    pub app_store_id_ios: Option<String>,
    /// Whether to open the form that writes a review. `false` unless set.
    pub write_review: Option<bool>,
}

/// Why a StoreReview operation failed.
#[crosstive::error]
pub enum StoreReviewError {
    /// The app is not on screen.
    Busy,
    /// The device has no store that can do it.
    Unavailable,
    /// On iOS, `app_store_id_ios` is missing or not a number.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The store reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
