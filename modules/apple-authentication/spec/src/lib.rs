//! Spec of the AppleAuthentication module: declarations only.

/// Sign in with Apple. Implemented in Swift, where the app needs the
/// `com.apple.developer.applesignin` entitlement, and in Kotlin with Apple's
/// web page, which needs a Services ID and one address on your server.
#[crosstive::module(
    name = "AppleAuthentication",
    kind = "platform",
    platforms(android, ios, tvos)
)]
pub trait AppleAuthentication {
    /// Shows Apple's sign-in sheet, or on Android Apple's page in the
    /// browser, asking for the user's name and email, and returns what they
    /// shared, or nothing when they closed it.
    async fn sign_in(
        &self,
        options: AppleSignInOptions,
    ) -> Result<Option<AppleCredential>, AppleAuthenticationError>;

    /// Whether a user who signed in still lets the app sign them in. `id` is
    /// the one of their credential. Ask when the app starts, and sign the
    /// user out unless the answer is `Authorized`.
    #[crosstive::platforms(ios, tvos)]
    async fn credential_state(
        &self,
        id: String,
    ) -> Result<AppleCredentialState, AppleAuthenticationError>;
}

/// Options of `sign_in`.
#[crosstive::record]
pub struct AppleSignInOptions {
    /// Text that comes back inside the identity token, which proves the token
    /// was issued for this sign-in.
    pub nonce: Option<String>,
    /// What Android needs. iOS and Apple TV ignore it.
    pub android: Option<AppleWebSignIn>,
}

/// How a sign-in on Apple's web page comes back to an Android app. Apple sends
/// its answer to `return_url`, and the server there passes it on to `app_url`.
#[crosstive::record]
pub struct AppleWebSignIn {
    /// The Services ID from the Apple developer account, such as
    /// `com.example.app.signin`.
    pub services_id: String,
    /// The `https://` address on your server that is registered as a return
    /// URL of the Services ID.
    pub return_url: String,
    /// The URL your server opens with Apple's answer, of a scheme only your
    /// app uses, such as `myapp://apple`.
    pub app_url: String,
}

/// What a user's Apple account says about the app.
#[crosstive::enumeration]
pub enum AppleCredentialState {
    /// The user signed in and has not changed their mind.
    Authorized,
    /// The user took the access away in the settings of their account.
    Revoked,
    /// This device's Apple account never signed in to the app.
    NotFound,
    /// The app moved to another team, and the user has a new `id` there.
    Transferred,
}

/// Apple's own button for signing in, drawn by the system in the user's
/// language. Apple's guidelines accept it as it is.
#[crosstive::view(name = "AppleButton", props = AppleButtonProps)]
#[crosstive::platforms(ios, tvos)]
pub trait AppleButton {
    /// The user pressed the button.
    #[crosstive::event]
    fn pressed(&self);
}

/// How an `AppleButton` looks.
#[crosstive::record]
pub struct AppleButtonProps {
    /// What the button says. `SignIn` unless set.
    pub title: Option<AppleButtonTitle>,
    /// Its colors. `Black` in the light appearance and `White` in the dark
    /// one unless set.
    pub color: Option<AppleButtonColor>,
    /// Radius of the corners in points. Apple's own unless set, and always
    /// on Apple TV.
    pub corner_radius: Option<f64>,
}

/// The texts Apple allows on its button.
#[crosstive::enumeration]
pub enum AppleButtonTitle {
    /// "Sign in with Apple".
    SignIn,
    /// "Continue with Apple".
    Continue,
    /// "Sign up with Apple".
    SignUp,
}

/// The colors Apple allows for its button.
#[crosstive::enumeration]
pub enum AppleButtonColor {
    /// White on black, for a light background.
    Black,
    /// Black on white, for a dark background.
    White,
    /// Black on white with an outline, for a white background.
    WhiteOutline,
}

/// What Apple returns for a signed-in user.
#[crosstive::record]
pub struct AppleCredential {
    /// Identifies the user to every app of the same team.
    pub id: String,
    /// Signed token a server verifies.
    pub id_token: Option<String>,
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
    /// Android only: `options.android` is missing, or one of its values cannot
    /// work.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// Android only: `scheme` in `crosstive.json` lacks the one of `app_url`.
    NotConfigured {
        /// What to add.
        message: String,
    },
    /// The app is not on screen, or a sign-in is already open.
    Busy,
    /// Android only: the device has no browser that can show Apple's page.
    Unavailable,
    /// Apple reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
