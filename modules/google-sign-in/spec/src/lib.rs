//! Spec of the GoogleSignIn module: declarations only.

/// Sign in with Google. Implemented in Swift, without Google's SDK, and in
/// Kotlin with Android's Credential Manager. The client IDs come from
/// `crosstive.json`, so JavaScript configures nothing.
#[crosstive::module(name = "GoogleSignIn", kind = "platform", platforms(android, ios))]
pub trait GoogleSignIn {
    /// Shows Google's account chooser and returns who signed in, or nothing
    /// when the user closed it.
    #[crosstive::requires(ios = "GIDClientID")]
    async fn sign_in(
        &self,
        options: GoogleSignInOptions,
    ) -> Result<Option<GoogleUser>, GoogleSignInError>;

    /// Forgets the account on this device, so the next sign-in shows the
    /// chooser again. The user stays signed in to Google itself.
    async fn sign_out(&self) -> Result<(), GoogleSignInError>;

    /// Takes back what the user allowed the app, and signs out. Google asks
    /// again at the next sign-in. Call it when the user deletes their account.
    /// It is about the account that signed in last on this device, and fails
    /// with `NotSignedIn` when there is none.
    async fn unlink(&self) -> Result<(), GoogleSignInError>;
}

/// How to sign in.
#[crosstive::record]
pub struct GoogleSignInOptions {
    /// Random text your server made. It comes back inside the ID token, which
    /// proves the token was issued for this sign-in.
    pub nonce: Option<String>,
}

/// A signed-in Google account.
#[crosstive::record]
pub struct GoogleUser {
    /// Identifies the account; it never changes.
    pub id: String,
    /// Signed token a server verifies. Its audience is the web client ID
    /// when the app sets one, otherwise the platform's client ID.
    pub id_token: String,
    /// Email address.
    pub email: Option<String>,
    /// Full name.
    pub name: Option<String>,
    /// Given name.
    pub given_name: Option<String>,
    /// Family name.
    pub family_name: Option<String>,
    /// URL of the profile photo.
    pub profile_image_url: Option<String>,
}

/// Why a GoogleSignIn operation failed.
#[crosstive::error]
pub enum GoogleSignInError {
    /// The client ID in `crosstive.json` is empty text. Only an Android app
    /// can be built that way; a build stops without the client ID.
    NotConfigured,
    /// The app is not on screen, or a sign-in is already open.
    Busy,
    /// The device cannot sign in: it has no Google Play services, or no
    /// Google account can be added.
    Unavailable,
    /// No account is signed in on this device. Sign in first.
    NotSignedIn,
    /// The network could not be reached.
    Network,
    /// Google reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
