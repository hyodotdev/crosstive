//! Spec of the Wifi module: declarations only.

/// Saves Wi-Fi networks for the user, connects the app to a device that has its
/// own Wi-Fi, and names the current network. Implemented in Swift and Kotlin.
#[crosstive::module(name = "Wifi", kind = "platform", platforms(android, ios))]
pub trait Wifi {
    /// Whether this device lets apps add Wi-Fi networks. It needs Android 11,
    /// and an iPhone rather than a simulator.
    fn can_save(&self) -> bool;

    /// Asks the user to save a network, and the phone connects to it whenever
    /// it is near. Returns `false` when the user refuses. On iOS the app needs
    /// the entitlement `com.apple.developer.networking.HotspotConfiguration`.
    async fn save(&self, network: WifiCredentials) -> Result<bool, WifiError>;

    /// Asks the user to connect to the Wi-Fi of a device nearby, such as a
    /// camera or a lamp that is not set up yet, and returns when the app can
    /// reach it. The app's traffic goes there until `leave`. iOS also ends it
    /// after 15 seconds of the app in the background. It needs
    /// Android 10, and on iOS the entitlements
    /// `com.apple.developer.networking.HotspotConfiguration` and
    /// `com.apple.developer.networking.wifi-info`.
    #[crosstive::requires(android = "android.permission.CHANGE_NETWORK_STATE")]
    async fn join(&self, network: WifiCredentials) -> Result<(), WifiError>;

    /// Leaves the network of `join`. On iOS also forgets one of `save`. Does
    /// nothing for a network the app did not add.
    async fn leave(&self, name: String);

    /// The network the phone is connected to. `None` without one, and also
    /// while the user does not let the app know the exact location, because
    /// the name of a network gives it away. On iOS the app needs the
    /// entitlement `com.apple.developer.networking.wifi-info`.
    #[crosstive::requires(android = "android.permission.ACCESS_FINE_LOCATION")]
    async fn current(&self) -> Option<WifiNetwork>;

    /// The connection of `join` ended by itself, such as when the device was
    /// turned off.
    #[crosstive::platforms(android)]
    #[crosstive::event]
    fn lost_android(&self) -> LostNetwork;
}

/// What it takes to connect to a network.
#[crosstive::record]
pub struct WifiCredentials {
    /// The name people see, or its beginning with `is_prefix`.
    pub name: String,
    /// The password. `None` for a network without one.
    pub password: Option<String>,
    /// How the network is protected. `Wpa2` unless set. iOS finds out by
    /// itself.
    pub security_android: Option<WifiSecurity>,
    /// Whether the network does not send its name. Android ignores it with
    /// `is_prefix`.
    pub is_hidden: Option<bool>,
    /// Whether `name` is only the beginning, such as `Camera-` for a device
    /// that ends its name with a number. For `join`: with `save`, Android
    /// fails with `InvalidInput`.
    pub is_prefix: Option<bool>,
}

/// How a network is protected.
#[crosstive::enumeration]
pub enum WifiSecurity {
    /// WPA2 with a password. Most networks still take it.
    Wpa2,
    /// WPA3 with a password.
    Wpa3,
}

/// A network the phone is connected to.
#[crosstive::record]
pub struct WifiNetwork {
    /// The name people see.
    pub name: String,
    /// The address of the access point, such as `a4:b1:c1:00:11:22`.
    pub access_point: String,
    /// The strength of the signal, from 0 to 1. `None` on iOS.
    pub strength_android: Option<f64>,
}

/// A network that is gone.
#[crosstive::record]
pub struct LostNetwork {
    /// Its name.
    pub name: String,
}

/// Why a network could not be used.
#[crosstive::error]
pub enum WifiError {
    /// This system does not let apps do this.
    Unsupported,
    /// The name or the password cannot be right.
    InvalidInput {
        /// What is wrong.
        message: String,
    },
    /// The user refused, or no such network is near.
    NotJoined,
    /// Another request is on the screen, or the app is not.
    Busy,
    /// The system refused.
    Failed {
        /// What it says.
        message: String,
    },
}
