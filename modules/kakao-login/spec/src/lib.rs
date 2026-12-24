//! Spec of the KakaoLogin module: declarations only.

/// Sign in with Kakao. Implemented in Swift and Kotlin on Kakao's SDK. The
/// app key comes from `crosstive.json`, so JavaScript configures nothing.
#[crosstive::module(name = "KakaoLogin", kind = "platform", platforms(android, ios))]
pub trait KakaoLogin {
    /// Signs in through KakaoTalk when it is installed and through Kakao's
    /// web page otherwise. Returns the tokens, or nothing when the user
    /// closed the screen.
    #[crosstive::requires(ios = "KAKAO_APP_KEY")]
    async fn sign_in(
        &self,
        options: KakaoSignInOptions,
    ) -> Result<Option<KakaoToken>, KakaoLoginError>;

    /// Asks the signed-in user to agree to more scopes, such as
    /// `account_email`, and returns new tokens, or nothing when they closed
    /// the screen.
    async fn request_scopes(
        &self,
        scopes: Vec<String>,
    ) -> Result<Option<KakaoToken>, KakaoLoginError>;

    /// What the signed-in user agreed to share.
    async fn profile(&self) -> Result<KakaoProfile, KakaoLoginError>;

    /// The service terms of the app and whether the user agreed to each.
    async fn service_terms(&self) -> Result<Vec<KakaoServiceTerm>, KakaoLoginError>;

    /// The user's default shipping address in Kakao, or nothing when they
    /// saved none. Needs the `shipping_address` scope.
    async fn shipping_address(&self) -> Result<Option<KakaoShippingAddress>, KakaoLoginError>;

    /// Deletes the tokens on this device. Does nothing when nobody is signed
    /// in.
    async fn sign_out(&self) -> Result<(), KakaoLoginError>;

    /// Disconnects the user's Kakao account from the app and deletes the
    /// tokens. They agree to everything again on the next sign-in.
    async fn unlink(&self) -> Result<(), KakaoLoginError>;
}

/// How to sign in.
#[crosstive::record]
pub struct KakaoSignInOptions {
    /// Random text your server made. It comes back inside the ID token. Only
    /// an app with OpenID Connect turned on receives an ID token.
    pub nonce: Option<String>,
    /// Tags of the service terms to show on the consent screen.
    pub service_terms: Option<Vec<String>>,
    /// Always asks for the Kakao account on the web page, even when
    /// KakaoTalk is installed. For a user who wants another account.
    pub web_only: Option<bool>,
}

/// Tokens of a signed-in Kakao user.
#[crosstive::record]
pub struct KakaoToken {
    /// Calls Kakao's API for the user.
    pub access_token: String,
    /// Gets a new access token. The SDK uses it by itself.
    pub refresh_token: String,
    /// Signed token a server verifies. Missing when OpenID Connect is off.
    pub id_token: Option<String>,
    /// When the access token stops working, in milliseconds since 1970.
    pub access_token_expires_at: f64,
    /// When the refresh token stops working, in milliseconds since 1970.
    pub refresh_token_expires_at: f64,
    /// What the user agreed to share.
    pub scopes: Vec<String>,
}

/// A Kakao user. A field is missing when the user did not agree to share it
/// or the app has no permission for it.
#[crosstive::record]
pub struct KakaoProfile {
    /// Identifies the user to this app; it never changes.
    pub id: String,
    /// Nickname.
    pub nickname: Option<String>,
    /// URL of the profile image.
    pub profile_image_url: Option<String>,
    /// URL of a small profile image.
    pub thumbnail_image_url: Option<String>,
    /// Email address.
    pub email: Option<String>,
    /// Whether Kakao verified the email address.
    pub email_verified: Option<bool>,
    /// Legal name.
    pub name: Option<String>,
    /// Phone number, such as `+82 10-1234-5678`.
    pub phone_number: Option<String>,
    /// Gender: `male` or `female`.
    pub gender: Option<String>,
    /// Age range, such as `20~29`.
    pub age_range: Option<String>,
    /// Year of birth, such as `1990`.
    pub birthyear: Option<String>,
    /// Birthday as month and day, such as `0131`.
    pub birthday: Option<String>,
}

/// One of the app's service terms.
#[crosstive::record]
pub struct KakaoServiceTerm {
    /// Tag set in Kakao's developer console.
    pub tag: String,
    /// Whether the user must agree to it.
    pub required: bool,
    /// Whether the user agreed.
    pub agreed: bool,
    /// When they agreed, in milliseconds since 1970.
    pub agreed_at: Option<f64>,
}

/// A shipping address saved in Kakao.
#[crosstive::record]
pub struct KakaoShippingAddress {
    /// Identifies the address.
    pub id: String,
    /// Name the user gave the address.
    pub name: Option<String>,
    /// Whether it is the default address.
    pub is_default: bool,
    /// Who receives the parcel.
    pub receiver_name: Option<String>,
    /// First phone number of the receiver.
    pub receiver_phone_number: Option<String>,
    /// Street or lot address.
    pub base_address: Option<String>,
    /// Apartment, floor, or unit.
    pub detail_address: Option<String>,
    /// Postal code.
    pub zone_number: Option<String>,
}

/// Why a KakaoLogin operation failed.
#[crosstive::error]
pub enum KakaoLoginError {
    /// The app key in `crosstive.json` is empty text. Only an Android app
    /// can be built that way; a build stops without the key.
    NotConfigured,
    /// The app is not on screen, or a sign-in is already open.
    Busy,
    /// Nobody is signed in, or the tokens expired.
    NotSignedIn,
    /// Kakao reported a failure.
    Failed {
        /// Kakao's name for the error, such as `InvalidRequest` or
        /// `InsufficientScope`.
        reason: Option<String>,
        /// What it reported.
        message: String,
    },
}
