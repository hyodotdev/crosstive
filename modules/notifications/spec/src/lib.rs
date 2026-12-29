//! Spec of the Notifications module: declarations only.

use std::collections::HashMap;

/// Shows notifications and reports the ones that arrive or are tapped, local
/// or remote. Implemented in Swift and Kotlin. Apple TV shows no
/// notifications, and a browser asks for a service worker the app would have
/// to host.
#[crosstive::module(name = "Notifications", kind = "platform", platforms(android, ios))]
pub trait Notifications {
    /// Whether the app may show notifications.
    async fn permission(&self) -> NotificationPermission;

    /// Asks the user once and returns the answer. Later calls return the
    /// answer without asking. Android before 13 allows notifications without
    /// asking.
    #[crosstive::requires(android = "android.permission.POST_NOTIFICATIONS")]
    async fn request_permission(&self, options: PermissionOptions) -> NotificationPermission;

    /// Opens the page of the system settings where the user allows or blocks
    /// the app's notifications.
    async fn open_settings(&self);

    /// Shows a notification now and returns its id.
    async fn show(&self, content: NotificationContent) -> Result<String, NotificationsError>;

    /// Shows a notification at a time, also when the app is closed, and
    /// returns its id. A time in the past shows it now. Android may show it
    /// a few minutes late to save battery.
    async fn schedule(
        &self,
        content: NotificationContent,
        at: f64,
    ) -> Result<String, NotificationsError>;

    /// Ids of the notifications that are scheduled and not shown yet.
    async fn scheduled(&self) -> Vec<String>;

    /// Removes a notification that is shown, or one that is scheduled. Does
    /// nothing for an unknown id.
    async fn cancel(&self, id: String);

    /// Removes every notification of the app, shown or scheduled.
    async fn cancel_all(&self);

    /// The number on the app's icon. Android shows a dot instead of a number
    /// on most launchers and returns the last number set.
    async fn badge(&self) -> u32;

    /// Sets the number on the app's icon; `0` removes it.
    async fn set_badge(&self, count: u32);

    /// How a notification that arrives while the app is in front is shown.
    /// Every part is on until this is called. Remote notifications follow it
    /// on iOS; Android hands a remote message to the app instead of showing
    /// it.
    fn set_foreground_presentation(&self, presentation: ForegroundPresentation);

    /// Creates a channel, or updates the name and description of one that
    /// exists. Android keeps the other settings of an existing channel,
    /// because the user owns them.
    #[crosstive::platforms(android)]
    async fn set_channel_android(&self, channel: NotificationChannel);

    /// Deletes a channel. Does nothing for an unknown id.
    #[crosstive::platforms(android)]
    async fn remove_channel_android(&self, id: String);

    /// Registers with Apple's push service and returns the device token as
    /// lowercase hex. A server sends this token to APNs.
    #[crosstive::platforms(ios)]
    async fn push_token_ios(&self) -> Result<String, NotificationsError>;

    /// A notification arrived while the app is in front.
    #[crosstive::event]
    fn received(&self) -> Notification;

    /// The user tapped a notification or one of its actions. The first
    /// listener also receives the taps from before it listened, including
    /// the one that started the app.
    #[crosstive::event]
    fn opened(&self) -> NotificationResponse;
}

/// Whether the app may show notifications.
#[crosstive::enumeration]
pub enum NotificationPermission {
    /// The user has not been asked.
    NotAsked,
    /// The user said no. Only the system settings change it.
    Denied,
    /// The user said yes.
    Granted,
    /// iOS delivers quietly to the notification list until the user decides.
    Provisional,
}

/// What to ask the user for.
#[crosstive::record]
pub struct PermissionOptions {
    /// Banners and the notification list. `true` when missing.
    pub alert: Option<bool>,
    /// The number on the app's icon. `true` when missing.
    pub badge: Option<bool>,
    /// Sounds. `true` when missing.
    pub sound: Option<bool>,
    /// iOS grants `Provisional` without a prompt. `false` when missing.
    /// Android ignores it.
    pub provisional_ios: Option<bool>,
}

/// A notification to show.
#[crosstive::record]
pub struct NotificationContent {
    /// Replaces the notification with the same id. A new id when missing.
    pub id: Option<String>,
    /// First line, in bold.
    pub title: Option<String>,
    /// Second line on iOS, and in the header on Android.
    pub subtitle: Option<String>,
    /// The message.
    pub body: Option<String>,
    /// Values the app gets back in `received` and `opened`.
    pub data: Option<HashMap<String, String>>,
    /// `file://` or `https://` URI of a picture shown with the notification.
    pub image_uri: Option<String>,
    /// Plays the default sound. `true` when missing.
    pub sound: Option<bool>,
    /// Sets the number on the app's icon when the notification is shown.
    pub badge: Option<u32>,
    /// Groups notifications with the same value.
    pub group: Option<String>,
    /// The Android channel. `default` when missing, which the module creates
    /// with the name "General".
    pub channel_id_android: Option<String>,
}

/// Which parts of a notification show while the app is in front.
#[crosstive::record]
pub struct ForegroundPresentation {
    /// The banner, and the entry in the notification list. `true` unless set.
    pub banner: Option<bool>,
    /// The sound. `true` unless set.
    pub sound: Option<bool>,
    /// The number on the app's icon. `true` unless set.
    pub badge: Option<bool>,
}

/// How much a channel's notifications interrupt.
#[crosstive::enumeration]
pub enum ChannelImportance {
    /// In the list only, without a sound.
    Low,
    /// In the list with a sound.
    Default,
    /// A banner with a sound.
    High,
}

/// A group of notifications the user controls as one in the Android
/// settings.
#[crosstive::record]
pub struct NotificationChannel {
    /// The id `NotificationContent.channel_id_android` names.
    pub id: String,
    /// The name the user sees in the settings.
    pub name: String,
    /// What the user reads below the name.
    pub description: Option<String>,
    /// `Default` when missing.
    pub importance: Option<ChannelImportance>,
    /// Vibrates. `true` when missing.
    pub vibration: Option<bool>,
}

/// A notification that arrived.
#[crosstive::record]
pub struct Notification {
    /// The id `show` returned, or the id the push service gave.
    pub id: String,
    /// First line.
    pub title: Option<String>,
    /// Second line.
    pub subtitle: Option<String>,
    /// The message.
    pub body: Option<String>,
    /// The values sent with it. A remote notification's custom keys, with
    /// values that are not strings as JSON.
    pub data: HashMap<String, String>,
    /// A push service sent it.
    pub remote: bool,
}

/// A tap on a notification.
#[crosstive::record]
pub struct NotificationResponse {
    /// The notification.
    pub notification: Notification,
    /// The action the user chose, or nothing for a tap on the notification
    /// itself.
    pub action_id: Option<String>,
}

/// Why a Notifications operation failed.
#[crosstive::error]
pub enum NotificationsError {
    /// The user has not allowed notifications.
    PermissionDenied,
    /// The picture at `image_uri` could not be read.
    Unreadable,
    /// No channel has this `channel_id_android`. Create it with
    /// `set_channel_android` first.
    NotFound,
    /// The device has no push service, such as an old iOS simulator.
    Unavailable {
        /// What iOS reported.
        message: String,
    },
    /// The app has no push entitlement under `ios.entitlements`.
    NotConfigured,
    /// Apple did not answer in 30 seconds, such as without a network.
    TimedOut,
    /// The system refused the notification.
    Failed {
        /// What it reported.
        message: String,
    },
}
