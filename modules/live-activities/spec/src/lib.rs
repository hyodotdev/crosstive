//! Spec of the LiveActivities module: declarations only.

/// Keeps something that is going on, such as a delivery, a ride, or a timer,
/// in view outside the app: a Live Activity on iOS 16.2, on the Lock Screen
/// and in the Dynamic Island, and a Live Update on Android 16, which is an
/// ongoing notification before that. Implemented in Swift and Kotlin.
#[crosstive::module(name = "LiveActivities", kind = "platform", platforms(android, ios))]
pub trait LiveActivities {
    /// Whether the app may show live activities.
    async fn permission(&self) -> Result<LiveActivityPermission, LiveActivitiesError>;

    /// Asks the user once and returns the answer. Only Android 13 and later
    /// ask; the user turns live activities of an app on and off in the
    /// settings of both systems.
    #[crosstive::requires(android = "android.permission.POST_NOTIFICATIONS")]
    async fn request_permission(&self) -> Result<LiveActivityPermission, LiveActivitiesError>;

    /// Shows a live activity and returns its id. The app has to be in front
    /// on iOS. One that runs with the same `options.id` gets this content
    /// instead of a second one.
    async fn start(
        &self,
        content: LiveActivityContent,
        options: StartOptions,
    ) -> Result<String, LiveActivitiesError>;

    /// Replaces everything a live activity shows. Works in the background,
    /// such as in a background task or a push message.
    async fn update(
        &self,
        id: String,
        content: LiveActivityContent,
        options: UpdateOptions,
    ) -> Result<(), LiveActivitiesError>;

    /// Ends a live activity. It goes away at once, unless `options.content`
    /// is there to leave a result. Does nothing for one that has ended.
    async fn end(&self, id: String, options: EndOptions) -> Result<(), LiveActivitiesError>;

    /// Ids of the live activities that run, also those from before the app
    /// started.
    async fn running(&self) -> Result<Vec<String>, LiveActivitiesError>;

    /// The user removed a live activity that was running, or the system
    /// ended it, as iOS does after eight hours.
    #[crosstive::event]
    fn removed(&self) -> RemovedLiveActivity;

    /// A token for Apple's push service, for a server that updates a live
    /// activity started with `options.push_ios`, or starts one from iOS 17.2. A
    /// new token replaces the last one.
    #[crosstive::event]
    #[crosstive::platforms(ios)]
    fn push_token_changed_ios(&self) -> LiveActivityToken;
}

/// Whether the app may show live activities.
#[crosstive::enumeration]
pub enum LiveActivityPermission {
    /// The user has not been asked.
    NotAsked,
    /// The user said no. Only the system settings change it.
    Denied,
    /// The app may show them.
    Granted,
}

/// What a live activity shows.
#[crosstive::record]
pub struct LiveActivityContent {
    /// What is going on, such as "Arriving soon".
    pub title: String,
    /// A line below the title.
    pub text: Option<String>,
    /// The state in a few characters, such as "8 min", for the Dynamic Island
    /// and Android's status bar. Up to 7 always fit. The time of `ends_at`
    /// or `started_at` when missing.
    pub short_text: Option<String>,
    /// The SF Symbol on iOS, such as `bicycle`. Android shows the app's
    /// notification icon.
    pub symbol_ios: Option<String>,
    /// `file://` or `https://` URI of a picture beside the text.
    pub image_uri: Option<String>,
    /// How much is done, from 0 to 1. Draws a bar.
    pub progress: Option<f64>,
    /// Divides the bar into this many parts, from 2 to 12.
    pub steps: Option<u32>,
    /// Counts up from this time, in milliseconds since 1970.
    pub started_at: Option<f64>,
    /// Counts down to this time, in milliseconds since 1970. Wins over
    /// `started_at`; with both and without `progress`, iOS fills the bar
    /// as time passes.
    pub ends_at: Option<f64>,
    /// Color of the bar, the symbol, and the time, as `#RRGGBB`.
    pub color: Option<String>,
    /// The link a tap opens the app with. Only opens the app when missing.
    pub url: Option<String>,
    /// Up to two buttons.
    pub buttons: Option<Vec<LiveActivityButton>>,
}

/// A button of a live activity, which opens the app.
#[crosstive::record]
pub struct LiveActivityButton {
    /// What the button says.
    pub title: String,
    /// The link it opens the app with.
    pub url: String,
}

/// How a live activity starts.
#[crosstive::record]
pub struct StartOptions {
    /// Names the live activity, such as the number of an order. A new id when
    /// missing.
    pub id: Option<String>,
    /// Gets a token for a server to update it, in `push_token_changed_ios`.
    /// `false` when missing.
    pub push_ios: Option<bool>,
}

/// How a live activity changes.
#[crosstive::record]
pub struct UpdateOptions {
    /// Lights up the screen and plays a sound. `false` when missing.
    pub alert: Option<bool>,
}

/// How a live activity ends.
#[crosstive::record]
pub struct EndOptions {
    /// What stays on the Lock Screen or in the notifications, such as
    /// "Delivered". Nothing stays when missing.
    pub content: Option<LiveActivityContent>,
    /// How long `content` stays, in milliseconds. The system decides when missing.
    /// iOS removes it after four hours at the latest.
    pub keep_ms: Option<f64>,
}

/// A live activity that went away without a call of `end`.
#[crosstive::record]
pub struct RemovedLiveActivity {
    /// Its id.
    pub id: String,
}

/// A token of Apple's push service.
#[crosstive::record]
pub struct LiveActivityToken {
    /// The live activity it updates, or `None` for the token that starts one.
    pub id: Option<String>,
    /// The token as lowercase hex.
    pub token: String,
}

/// Why a call failed.
#[crosstive::error]
pub enum LiveActivitiesError {
    /// The system is too old: before iOS 16.2.
    Unavailable,
    /// The user does not allow them.
    PermissionDenied,
    /// iOS starts one only while the app is in front.
    Busy,
    /// As many run already as the system allows.
    TooMany,
    /// The content is larger than 4 KB.
    TooLarge,
    /// No live activity with this id runs.
    NotFound,
    /// The picture could not be read.
    Unreadable,
    /// The content cannot be shown.
    InvalidInput {
        /// What is wrong with it.
        message: String,
    },
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
