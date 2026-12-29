//! Spec of the Passkeys module: declarations only.

/// Signs users in with a passkey instead of a password. Implemented in Swift
/// and Kotlin, and in TypeScript on the web.
///
/// The options come from your server and the answers go back to it, both in the
/// JSON form of the WebAuthn standard, which server libraries read and write.
#[crosstive::module(name = "Passkeys", kind = "platform", platforms(android, ios, web))]
pub trait Passkeys {
    /// Whether the system has passkeys at all. The user may still have none.
    fn is_available(&self) -> bool;

    /// Asks the user to create a passkey, and returns what the server stores, or
    /// `None` when the user closed the sheet. `options` is a
    /// `PublicKeyCredentialCreationOptionsJSON`.
    async fn create(
        &self,
        options: crosstive::Json,
    ) -> Result<Option<crosstive::Json>, PasskeysError>;

    /// Asks the user to sign in with a passkey, and returns what the server
    /// checks, or `None` when the user closed the sheet. `options` is a
    /// `PublicKeyCredentialRequestOptionsJSON`.
    async fn get(&self, options: crosstive::Json)
    -> Result<Option<crosstive::Json>, PasskeysError>;
}

/// Why there is no passkey.
#[crosstive::error]
pub enum PasskeysError {
    /// This device has no passkeys, or no password manager that keeps them.
    Unavailable,
    /// The user has a passkey of this account already.
    Exists,
    /// The device has no passkey for this website. iOS and browsers tell the
    /// user themselves.
    NotFound,
    /// The app is not on screen, or a sheet is already open.
    Busy,
    /// The options lack something or hold a wrong value.
    InvalidInput {
        /// What is wrong.
        message: String,
    },
    /// The system reported a failure, such as an app the website does not name.
    Failed {
        /// What the system reported.
        message: String,
    },
}
