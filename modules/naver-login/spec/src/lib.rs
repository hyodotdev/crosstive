//! Spec of the NaverLogin module: declarations only.

/// Sign in with Naver. Implemented in Swift and Kotlin on Naver's SDK. The
/// client ID comes from `crosstive.json`, so JavaScript configures nothing.
#[crosstive::module(name = "NaverLogin", kind = "platform", platforms(android, ios))]
pub trait NaverLogin {
    /// Signs in through the Naver app when it is installed and through
    /// Naver's web page otherwise. Returns the tokens, or nothing when the
    /// user closed the screen.
    #[crosstive::requires(ios = "NidClientID")]
    async fn sign_in(&self) -> Result<Option<NaverToken>, NaverLoginError>;

    /// What the signed-in user agreed to share.
    async fn profile(&self) -> Result<NaverProfile, NaverLoginError>;

    /// Deletes the tokens on this device. Does nothing when nobody is signed
    /// in.
    async fn sign_out(&self) -> Result<(), NaverLoginError>;

    /// Disconnects the user's Naver account from the app and deletes the
    /// tokens. They agree to everything again on the next sign-in.
    async fn unlink(&self) -> Result<(), NaverLoginError>;
}

/// Tokens of a signed-in Naver user.
#[crosstive::record]
pub struct NaverToken {
    /// Calls Naver's API for the user. It lasts an hour, and Naver's SDK
    /// issues no refresh token: sign in again after that.
    pub access_token: String,
    /// Signed token a server verifies. Missing when the app does not use
    /// OpenID Connect.
    pub id_token: Option<String>,
    /// When the access token stops working, in milliseconds since 1970.
    pub access_token_expires_at: f64,
}

/// A Naver user. A field is missing when the user did not agree to share it.
#[crosstive::record]
pub struct NaverProfile {
    /// Identifies the user to this app; it never changes.
    pub id: String,
    /// Legal name.
    pub name: Option<String>,
    /// Nickname.
    pub nickname: Option<String>,
    /// Email address.
    pub email: Option<String>,
    /// URL of the profile image.
    pub profile_image_url: Option<String>,
    /// Phone number, such as `010-1234-5678`.
    pub phone_number: Option<String>,
    /// Gender: `M`, `F`, or `U` when unknown.
    pub gender: Option<String>,
    /// Age range, such as `20-29`.
    pub age: Option<String>,
    /// Year of birth, such as `1990`.
    pub birthyear: Option<String>,
    /// Birthday as month and day, such as `01-31`.
    pub birthday: Option<String>,
}

/// Why a NaverLogin operation failed.
#[crosstive::error]
pub enum NaverLoginError {
    /// The client ID in `crosstive.json` is empty text. Only an Android app
    /// can be built that way; a build stops without the client ID.
    NotConfigured,
    /// The app is not on screen, or a sign-in is already open.
    Busy,
    /// Nobody is signed in, or the tokens expired.
    NotSignedIn,
    /// Naver reported a failure.
    Failed {
        /// Naver's error code.
        reason: Option<String>,
        /// What it reported.
        message: String,
    },
}
