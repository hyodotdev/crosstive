//! Spec of the GoogleMobileAds module: declarations only.

/// Shows ads from Google AdMob, and asks for the consent they need. Implemented in Swift and Kotlin with the Google Mobile Ads
/// SDK and the User Messaging Platform.
#[crosstive::module(name = "GoogleMobileAds", kind = "platform", platforms(android, ios))]
pub trait GoogleMobileAds {
    /// Starts the SDK. Call it once, after consent is settled, before the
    /// first ad loads. Calling it again does nothing.
    async fn start(&self) -> Result<(), GoogleMobileAdsError>;

    /// Sets what applies to every ad request from now on.
    async fn configure(&self, settings: AdSettings) -> Result<(), GoogleMobileAdsError>;

    /// Asks Google whether this user must be asked for consent. Call it at
    /// every app start.
    async fn update_consent(
        &self,
        options: ConsentOptions,
    ) -> Result<ConsentState, GoogleMobileAdsError>;

    /// Shows the consent form when `update_consent` found one is required,
    /// and waits until the user answers. Returns at once otherwise.
    async fn show_consent_form(&self) -> Result<ConsentState, GoogleMobileAdsError>;

    /// Shows the form where the user changes their answer, for a "Privacy
    /// settings" button. Offer it when `privacy_options_required` is
    /// `true`.
    async fn show_privacy_options(&self) -> Result<ConsentState, GoogleMobileAdsError>;

    /// The consent state the device holds, without asking Google.
    async fn consent(&self) -> ConsentState;

    /// Forgets the user's answer, for testing.
    async fn reset_consent(&self);

    /// Loads a full-screen ad and keeps it until `show`. Loading the same
    /// unit again replaces what is kept.
    async fn load(
        &self,
        format: FullScreenFormat,
        unit_id: String,
        options: AdRequest,
    ) -> Result<(), GoogleMobileAdsError>;

    /// Whether `load` holds an ad for this unit that can still be shown.
    async fn is_loaded(&self, unit_id: String) -> bool;

    /// Shows the ad `load` holds for this unit over the app and waits
    /// until the user closes it. Returns what a rewarded ad earned, or
    /// `None`.
    async fn show(&self, unit_id: String) -> Result<Option<AdReward>, GoogleMobileAdsError>;

    /// Opens Google's ad inspector, which shows what each ad unit loads,
    /// on a test device.
    async fn open_ad_inspector(&self) -> Result<(), GoogleMobileAdsError>;

    /// An ad earned money. Sent for full-screen ads; a view has its own.
    #[crosstive::event]
    fn paid(&self) -> AdRevenue;

    /// The user touched a full-screen ad.
    #[crosstive::event]
    fn clicked(&self) -> AdUnit;
}

/// A banner. It loads when `unit_id` is set and again when it changes.
#[crosstive::view(name = "BannerAd", props = BannerAdProps)]
pub trait BannerAd {
    /// Loads another ad into the banner.
    fn reload(&self);

    /// An ad arrived. Give the view this height.
    #[crosstive::event]
    fn loaded(&self) -> AdSize;

    /// No ad arrived.
    #[crosstive::event]
    fn failed(&self) -> AdFailure;

    /// The ad was seen.
    #[crosstive::event]
    fn impression_recorded(&self) -> AdUnit;

    /// The user touched the ad.
    #[crosstive::event]
    fn clicked(&self) -> AdUnit;

    /// The ad earned money.
    #[crosstive::event]
    fn paid(&self) -> AdRevenue;
}

/// A native ad drawn in the app's own colors: icon, headline, text, a
/// picture or video, and a button. It loads when `unit_id` is set.
#[crosstive::view(name = "NativeAd", props = NativeAdProps)]
pub trait NativeAd {
    /// Loads another ad into the view.
    fn reload(&self);

    /// An ad arrived and is drawn.
    #[crosstive::event]
    fn loaded(&self) -> NativeAdContent;

    /// No ad arrived. Hide the view.
    #[crosstive::event]
    fn failed(&self) -> AdFailure;

    /// The ad was seen.
    #[crosstive::event]
    fn impression_recorded(&self) -> AdUnit;

    /// The user touched the ad.
    #[crosstive::event]
    fn clicked(&self) -> AdUnit;

    /// The ad earned money.
    #[crosstive::event]
    fn paid(&self) -> AdRevenue;
}

/// What applies to every ad request.
#[crosstive::record]
pub struct AdSettings {
    /// Devices that get test ads: the ids the SDK prints in the log.
    pub test_device_ids: Option<Vec<String>>,
    /// The most mature ads the app shows. Google's choice unless set.
    pub max_content_rating: Option<AdContentRating>,
    /// Whether the app is directed at children, under COPPA. `false` tells
    /// Google nothing, as when it is not set.
    pub child_directed: Option<bool>,
    /// Whether the user is under the age of consent, under the GDPR. Google
    /// has one setting for this and `child_directed`, which either turns on.
    pub under_age_of_consent: Option<bool>,
    /// Whether the sound of every ad is off. `false` unless set.
    pub muted: Option<bool>,
    /// Loudness of every ad from `0` to `1`. `1` unless set. `configure`
    /// rejects another value with `InvalidInput`.
    pub volume: Option<f64>,
}

/// The most mature ads an app shows.
#[crosstive::enumeration]
pub enum AdContentRating {
    /// For everyone.
    General,
    /// Parental guidance.
    ParentalGuidance,
    /// Teenagers.
    Teen,
    /// Adults.
    MatureAudience,
}

/// How consent is asked.
#[crosstive::record]
pub struct ConsentOptions {
    /// Whether the user is under the age of consent. `false` unless set.
    pub under_age_of_consent: Option<bool>,
    /// Pretends the device is in this region, on a test device.
    pub debug_geography: Option<DebugGeography>,
    /// Devices `debug_geography` applies to: the ids the SDK prints in
    /// the log. A simulator is always one.
    pub test_device_ids: Option<Vec<String>>,
}

/// A region to pretend to be in.
#[crosstive::enumeration]
pub enum DebugGeography {
    /// The European Economic Area.
    Eea,
    /// A United States state with its own privacy law.
    RegulatedUsState,
    /// Anywhere else.
    Other,
}

/// What is known about the user's consent.
#[crosstive::record]
pub struct ConsentState {
    /// Whether the user must be asked.
    pub status: ConsentStatus,
    /// Whether the app may load ads now.
    pub can_request_ads: bool,
    /// Whether the app must offer a way to `show_privacy_options`.
    pub privacy_options_required: bool,
    /// Whether a form is ready to show.
    pub form_available: bool,
}

/// Whether the user must be asked for consent.
#[crosstive::enumeration]
pub enum ConsentStatus {
    /// `update_consent` has not answered yet.
    Unknown,
    /// The user must be asked and has not answered.
    Required,
    /// No consent is needed where the user is.
    NotRequired,
    /// The user answered.
    Obtained,
}

/// A kind of full-screen ad.
#[crosstive::enumeration]
pub enum FullScreenFormat {
    /// Between two screens.
    Interstitial,
    /// The user watches for a reward.
    Rewarded,
    /// Between two screens, with a reward and no choice to watch.
    RewardedInterstitial,
    /// When the app opens or comes back.
    AppOpen,
}

/// What an ad request says.
#[crosstive::record]
pub struct AdRequest {
    /// Words about the screen's content, for matching ads.
    pub keywords: Option<Vec<String>>,
    /// A web page with the same content as the screen.
    pub content_url: Option<String>,
    /// Whether to ask for ads that are not personalized. `false` unless
    /// set. The consent form's answer applies without it.
    pub non_personalized: Option<bool>,
    /// For a rewarded ad: the user id Google sends to the app's server
    /// when the reward is earned.
    pub reward_user_id: Option<String>,
    /// For a rewarded ad: text Google sends along to the app's server.
    pub reward_custom_data: Option<String>,
}

/// What a rewarded ad earned.
#[crosstive::record]
pub struct AdReward {
    /// The kind set in AdMob, such as `coins`.
    pub kind: String,
    /// How many.
    pub amount: f64,
}

/// An ad unit.
#[crosstive::record]
pub struct AdUnit {
    /// The unit id the ad was loaded for.
    pub unit_id: String,
}

/// Money an ad earned.
#[crosstive::record]
pub struct AdRevenue {
    /// The unit id the ad was loaded for.
    pub unit_id: String,
    /// The amount, in `currency`.
    pub value: f64,
    /// An ISO 4217 code, such as `USD`.
    pub currency: String,
    /// How sure the amount is.
    pub precision: AdRevenuePrecision,
}

/// How sure an ad's revenue is.
#[crosstive::enumeration]
pub enum AdRevenuePrecision {
    /// Not known.
    Unknown,
    /// An estimate.
    Estimated,
    /// What the publisher set as a floor.
    PublisherProvided,
    /// The exact amount.
    Precise,
}

/// What a banner shows.
#[crosstive::record]
pub struct BannerAdProps {
    /// The ad unit id from AdMob. Nothing loads while it is `None`.
    pub unit_id: Option<String>,
    /// The shape of the banner. `AnchoredAdaptive` unless set.
    pub size: Option<BannerSize>,
    /// The most height an `InlineAdaptive` banner takes, in points. The
    /// screen's height unless set.
    pub max_height: Option<f64>,
    /// What the request says.
    pub request: Option<AdRequest>,
}

/// The shape of a banner.
#[crosstive::enumeration]
pub enum BannerSize {
    /// As wide as the view, with the height Google picks for the top or
    /// bottom of a screen.
    AnchoredAdaptive,
    /// As wide as the view, with a height that fits a scrolling screen.
    InlineAdaptive,
    /// 320 by 50 points.
    Banner,
    /// 320 by 100 points.
    LargeBanner,
    /// 300 by 250 points.
    MediumRectangle,
}

/// The size of a loaded ad.
#[crosstive::record]
pub struct AdSize {
    /// Width in points.
    pub width: f64,
    /// Height in points.
    pub height: f64,
}

/// What a native ad view shows.
#[crosstive::record]
pub struct NativeAdProps {
    /// The ad unit id from AdMob. Nothing loads while it is `None`.
    pub unit_id: Option<String>,
    /// How the parts are laid out. `Medium` unless set.
    pub layout: Option<NativeAdLayout>,
    /// What the request says.
    pub request: Option<AdRequest>,
    /// Color behind the ad, as `#RRGGBB` or `#RRGGBBAA`.
    pub background_color: Option<String>,
    /// Color of the headline.
    pub headline_color: Option<String>,
    /// Color of the text and the advertiser's name.
    pub body_color: Option<String>,
    /// Color of the button.
    pub button_color: Option<String>,
    /// Color of the button's text.
    pub button_text_color: Option<String>,
    /// The word that marks the ad as one, in the user's language. `Ad`
    /// unless set.
    pub badge_text: Option<String>,
    /// Color of the badge. Yellow in `Small` and `Medium`, and the color of
    /// the text in `Row` and `Card`, unless set.
    pub badge_color: Option<String>,
    /// The font of every text, by the name `fontFamily` has in a React Native
    /// style. The system's unless set.
    pub font_family: Option<String>,
    /// The font of the headline and the button. `font_family` in bold unless
    /// set.
    pub headline_font_family: Option<String>,
    /// Radius of the button's and the picture's corners, in points.
    pub corner_radius: Option<f64>,
    /// Whether a video starts without sound. `true` unless set.
    pub video_muted: Option<bool>,
}

/// How a native ad is laid out.
#[crosstive::enumeration]
pub enum NativeAdLayout {
    /// One row: icon, headline, text, and the button. About 90 points
    /// high, and 144 with a video, which stands beside them.
    Small,
    /// The picture or video on top, then icon, headline, text, and the
    /// button.
    Medium,
    /// One row like a chat or a contact in a list: icon, headline over
    /// one line of text with the badge, a small picture, and the button. 72
    /// to 90 points high, and 144 with a video, which stands beside the rest.
    Row,
    /// A card like a post in a feed: icon, headline, and advertiser with the
    /// badge at the end, then text, the picture or video cropped to a fixed
    /// height, and a button as wide as the card.
    Card,
}

/// What a loaded native ad holds.
#[crosstive::record]
pub struct NativeAdContent {
    /// The headline.
    pub headline: String,
    /// The advertiser's name, when the ad has one.
    pub advertiser: Option<String>,
    /// Whether the ad has a video.
    pub has_video: bool,
    /// Width of the picture or video divided by its height, or `None`
    /// when the ad has none.
    pub media_aspect_ratio: Option<f64>,
    /// The height the view needs at its width, in points.
    pub height: f64,
}

/// An ad that did not load.
#[crosstive::record]
pub struct AdFailure {
    /// The unit id asked for.
    pub unit_id: String,
    /// Google's error code.
    pub error_code: i32,
    /// What Google reported.
    pub message: String,
}

/// Why a GoogleMobileAds operation failed.
#[crosstive::error]
pub enum GoogleMobileAdsError {
    /// The app sets no AdMob app id.
    NotConfigured,
    /// The app is not on screen, or another full-screen ad or form shows.
    Busy,
    /// `show` found no ad for the unit: `load` was not called, has not
    /// finished, or the ad was shown or expired.
    NotLoaded,
    /// No ad arrived.
    LoadFailed {
        /// Google's error code.
        error_code: i32,
        /// What Google reported.
        message: String,
    },
    /// The volume is not from `0` to `1`.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The ad or the form could not be shown, or consent could not be
    /// updated.
    Failed {
        /// What Google reported.
        message: String,
    },
}
