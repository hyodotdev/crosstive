//! Spec of the FirebaseMessaging module: declarations only.

use std::collections::HashMap;

/// Receives Firebase Cloud Messaging: the ID a server sends to, and the
/// messages. Implemented in Swift and Kotlin with Firebase's SDK. It shows
/// nothing itself: the system shows a notification message while the app is
/// in the background, and `@crosstive/notifications` reports its tap.
#[crosstive::module(name = "FirebaseMessaging", kind = "platform", platforms(android, ios))]
pub trait FirebaseMessaging {
    /// Registers this app on this device with Firebase and returns its
    /// Firebase installation ID, which a server sends to as `fid`. On iOS it
    /// registers with Apple's push service first, which needs no permission.
    /// Call it at every start and send the ID to the server each time.
    async fn register(&self) -> Result<String, FirebaseMessagingError>;

    /// Ends the registration, so a message sent to the ID fails until
    /// `register` is called again.
    async fn unregister(&self) -> Result<(), FirebaseMessagingError>;

    /// Receives the messages sent to a topic. The name has letters, digits,
    /// and `-_.~%`.
    async fn subscribe(&self, topic: String) -> Result<(), FirebaseMessagingError>;

    /// Stops receiving the messages of a topic.
    async fn unsubscribe(&self, topic: String) -> Result<(), FirebaseMessagingError>;

    /// Firebase registered the app, at a start or after the ID changed. Send
    /// the ID to the server.
    #[crosstive::event]
    fn registered(&self) -> FirebaseRegistration;

    /// A message arrived. Android does not show a notification message that
    /// arrives while the app is in front; show it with
    /// `@crosstive/notifications`. iOS shows it and also reports it there. A
    /// data message also starts an app that is closed, without a screen, so
    /// listen in a file that `index.js` imports, not in a component. A message
    /// from before the listener is reported to it. The app has about ten
    /// seconds for it in the background.
    #[crosstive::event]
    fn received(&self) -> RemoteMessage;
}

/// A registration with Firebase.
#[crosstive::record]
pub struct FirebaseRegistration {
    /// The Firebase installation ID.
    pub installation_id: String,
}

/// A message from Firebase Cloud Messaging.
#[crosstive::record]
pub struct RemoteMessage {
    /// The id Firebase gave the message.
    pub message_id: Option<String>,
    /// The `data` of the message. Values that are not strings arrive as
    /// JSON.
    pub data: HashMap<String, String>,
    /// Title of the `notification` part, when the message has one.
    pub title: Option<String>,
    /// Body of the `notification` part.
    pub body: Option<String>,
    /// Picture of the `notification` part.
    pub image_uri: Option<String>,
}

/// Why a FirebaseMessaging operation failed.
#[crosstive::error]
pub enum FirebaseMessagingError {
    /// `crosstive.json` lacks the Firebase keys of the app, or on iOS the push
    /// entitlement under `ios.entitlements`.
    NotConfigured,
    /// The device has no push service: Google Play services are missing, or
    /// an iOS simulator has no connection to Apple's.
    Unavailable {
        /// What the system reported.
        message: String,
    },
    /// The topic has a character that Firebase does not take. It takes
    /// letters, digits, and `-_.~%`.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The device is offline, or Firebase did not answer in 30 seconds. It
    /// still makes the change of a topic once there is a network.
    Network,
    /// Firebase reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
