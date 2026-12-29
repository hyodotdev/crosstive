//! Spec of the Calls module: declarations only.

/// Shows the calls of an app the way the phone shows its own: on the lock
/// screen, in the car, and on a headset's button. The sound and the picture of a
/// call are the app's, such as with WebRTC. Implemented in Swift with CallKit,
/// and in Kotlin with Android's telephony library.
#[crosstive::module(name = "Calls", kind = "platform", platforms(android, ios))]
pub trait Calls {
    /// Rings for a call from someone else. Resolves once the phone rings; the
    /// answer comes as `answered` or `ended`. A call that nobody answers for a
    /// minute ends by itself.
    async fn show_incoming(&self, call: Call) -> Result<(), CallsError>;

    /// Tells the system that the user calls someone. Resolves once the app may
    /// connect.
    async fn start_outgoing(&self, call: Call) -> Result<(), CallsError>;

    /// The other side of an outgoing call picked up, so its time runs.
    async fn set_connected(&self, id: String) -> Result<(), CallsError>;

    /// Answers a call that rings, from a button of the app.
    async fn answer(&self, id: String) -> Result<(), CallsError>;

    /// Ends a call, whichever state it is in. Ending one that is over does
    /// nothing. Why it ended shows in the phone's list of calls.
    async fn end(&self, id: String, reason: Option<EndReason>) -> Result<(), CallsError>;

    /// Turns the microphone of a call off or on, so the system's own screen
    /// shows it. The app stops its sound itself.
    async fn set_muted(&self, id: String, muted: bool) -> Result<(), CallsError>;

    /// Puts a call on hold, or takes it back.
    async fn set_on_hold(&self, id: String, on_hold: bool) -> Result<(), CallsError>;

    /// The calls that are not over, such as the one the app was started for.
    async fn active(&self) -> Vec<ActiveCall>;

    /// The address of this device for calls, which your server sends to Apple's
    /// push service. A push to it rings also when the app is closed. `None`
    /// until Apple gave one; `push_token_changed_ios` tells.
    #[crosstive::platforms(ios)]
    fn push_token_ios(&self) -> Option<String>;

    /// The device got an address for calls, or another one.
    #[crosstive::event]
    #[crosstive::platforms(ios)]
    fn push_token_changed_ios(&self) -> PushToken;

    /// The user answered, on the phone's screen or a headset. Connect now.
    #[crosstive::event]
    fn answered(&self) -> CallId;

    /// A call is over that the app did not end: the user hung up or refused it,
    /// nobody answered it for a minute, or the system ended it.
    #[crosstive::event]
    fn ended(&self) -> CallId;

    /// The user turned the microphone off or on outside the app.
    #[crosstive::event]
    fn mute_changed(&self) -> MuteChange;

    /// The system put a call on hold or took it back, such as for another call.
    #[crosstive::event]
    fn hold_changed(&self) -> HoldChange;

    /// The microphone and the speaker belong to the app's call now, or no longer.
    /// Start the sound here and not earlier: iOS gives the app none before.
    #[crosstive::event]
    fn audio_changed(&self) -> AudioChange;
}

/// Someone who calls or is called.
#[crosstive::record]
pub struct Call {
    /// Names the call for the other members: a UUID, such as from
    /// `Crypto.randomUuid`.
    pub id: String,
    /// Who it is, as the phone shows it.
    pub name: String,
    /// Their phone number, email address, or name in your app. The user calls
    /// them back with it.
    pub handle: String,
    /// Whether it has a picture. Not unless set.
    pub video: Option<bool>,
}

/// A call that is not over.
#[crosstive::record]
pub struct ActiveCall {
    /// The one given at its start.
    pub id: String,
    /// How far it is.
    pub state: CallState,
    /// Whether the microphone is off.
    pub muted: bool,
}

/// How far a call is.
#[crosstive::enumeration]
pub enum CallState {
    /// Someone calls, and the phone rings.
    Ringing,
    /// The app calls, and nobody picked up yet.
    Dialing,
    /// Both sides talk.
    Connected,
    /// It waits.
    OnHold,
}

/// Why a call ended.
#[crosstive::enumeration]
pub enum EndReason {
    /// The user of this phone ended it. The reason unless given.
    HungUp,
    /// The other side ended it.
    RemoteHungUp,
    /// Nobody picked up in time: a missed call.
    Unanswered,
    /// The user answered or refused it on another device.
    ElsewhereHandled,
    /// It could not connect.
    Failed,
}

/// Which call an event is about.
#[crosstive::record]
pub struct CallId {
    /// The one given at its start.
    pub id: String,
}

/// A microphone that was turned off or on.
#[crosstive::record]
pub struct MuteChange {
    /// The call.
    pub id: String,
    /// Whether it is off now.
    pub muted: bool,
}

/// A call that waits or goes on.
#[crosstive::record]
pub struct HoldChange {
    /// The call.
    pub id: String,
    /// Whether it waits now.
    pub on_hold: bool,
}

/// Whether the app may use the sound of the phone for its call.
#[crosstive::record]
pub struct AudioChange {
    /// Start the sound when it is `true`, and stop it when not.
    pub active: bool,
}

/// An address for calls.
#[crosstive::record]
pub struct PushToken {
    /// In hexadecimal, as Apple's push service takes it.
    pub token: String,
}

/// Why a Calls operation failed.
#[crosstive::error]
pub enum CallsError {
    /// This device cannot show calls: a browser, or Android before 8.
    Unavailable,
    /// The `id` is no UUID, or a text is empty.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// No call has this `id`, or it is over.
    NotFound,
    /// iOS did not let it ring: the user blocked the caller or turned on Do Not
    /// Disturb. Android does not tell.
    Filtered,
    /// The app is not set up for calls. On iOS it lacks the background mode
    /// `voip`, on Android the permission `MANAGE_OWN_CALLS`, which the module
    /// brings.
    NotConfigured,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
