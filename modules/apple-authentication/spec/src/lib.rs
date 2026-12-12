//! Spec of the AppleAuthentication module: declarations only.

/// Sign in with Apple. Implemented in Swift; the app needs the
/// `com.apple.developer.applesignin` entitlement.
#[crosstive::module(name = "AppleAuthentication", kind = "platform", platforms(ios, tvos))]
pub trait AppleAuthentication {
    /// Shows Apple's sign-in sheet, asking for the user's name and email, and
    /// returns what they shared, or nothing when they closed the sheet.
    async fn sign_in(&self) -> Result<Option<AppleCredential>, AppleAuthenticationError>;
}

/// What Apple returns for a signed-in user.
#[crosstive::record]
pub struct AppleCredential {
    /// Identifies the user to every app of the same team.
    pub user: String,
    /// Signed token a server verifies.
    pub identity_token: Option<String>,
    /// One-time code a server exchanges for tokens.
    pub authorization_code: Option<String>,
    /// Email address, only the first time the user signs in.
    pub email: Option<String>,
    /// Given name, only the first time the user signs in.
    pub given_name: Option<String>,
    /// Family name, only the first time the user signs in.
    pub family_name: Option<String>,
}

/// Why signing in failed.
#[crosstive::error]
pub enum AppleAuthenticationError {
    /// The app is not on screen, or a sign-in sheet is already open.
    Busy,
    /// Apple reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
