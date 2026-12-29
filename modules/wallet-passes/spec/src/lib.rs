//! Spec of the WalletPasses module: declarations only.

/// Puts tickets, boarding passes, and member cards into Apple Wallet and Google
/// Wallet. Your server makes and signs the pass. Implemented in Swift with
/// PassKit, and in Kotlin with Google's wallet library.
#[crosstive::module(name = "WalletPasses", kind = "platform", platforms(android, ios))]
pub trait WalletPasses {
    /// Whether the user has a wallet that takes passes. Show a button for one
    /// only then.
    async fn can_add(&self) -> bool;

    /// Shows passes, and lets the user add them. Resolves with whether they are
    /// in Apple Wallet afterwards. Takes addresses of `.pkpass` files: of the
    /// app or on the web.
    #[crosstive::platforms(ios)]
    async fn add_ios(&self, pass_uris: Vec<String>) -> Result<bool, WalletPassesError>;

    /// Shows the passes of a signed token, and lets the user add them. Resolves
    /// with whether the user did.
    #[crosstive::platforms(android)]
    async fn add_android(&self, jwt: String) -> Result<bool, WalletPassesError>;

    /// Whether a pass of your team is in Apple Wallet. Only an app signed for
    /// the pass type sees it.
    #[crosstive::platforms(ios)]
    async fn has_ios(&self, pass_type: String, serial_number: String) -> bool;

    /// Opens Apple Wallet with a pass of your team. Resolves with `false` when
    /// it is not there.
    #[crosstive::platforms(ios)]
    async fn open_ios(&self, pass_type: String, serial_number: String) -> bool;
}

/// Apple's own "Add to Apple Wallet" button, which Apple asks apps to use. It
/// speaks the user's language, and fills the size its style gives it.
#[crosstive::view(name = "AddPassButton", props = AddPassButtonProps)]
#[crosstive::platforms(ios)]
pub trait AddPassButton {
    /// The user pressed it. Call `add_ios`.
    #[crosstive::event]
    fn pressed(&self);
}

/// How the button looks.
#[crosstive::record]
pub struct AddPassButtonProps {
    /// Draws a light line around it, for a dark background. None unless set.
    pub outlined: Option<bool>,
}

/// Why a WalletPasses operation failed.
#[crosstive::error]
pub enum WalletPassesError {
    /// The device has no wallet that takes passes.
    Unavailable,
    /// The app is not on screen, or a pass shows already.
    Busy,
    /// An address is not one, or a pass is not signed as the wallet needs it.
    InvalidInput {
        /// What is wrong with it.
        message: String,
    },
    /// The file of a pass is missing, or the app cannot read it.
    Unreadable {
        /// Which one, and why.
        message: String,
    },
    /// A pass on the web could not be loaded.
    Network {
        /// What the server or the system reported.
        message: String,
    },
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
