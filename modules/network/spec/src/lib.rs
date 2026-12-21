//! Spec of the Network module: declarations only.

/// Tells how the device is connected. Implemented in Swift and Kotlin, and
/// in TypeScript on the web.
#[crosstive::module(
    name = "Network",
    kind = "platform",
    platforms(android, ios, tvos, web)
)]
pub trait Network {
    /// The connection now.
    #[crosstive::requires(android = "android.permission.ACCESS_NETWORK_STATE")]
    async fn state(&self) -> NetworkState;

    /// The device's address on the network the app's traffic uses: IPv4
    /// when it has one, else IPv6. `None` without a network. It is the
    /// address inside the local network, not the one a server sees.
    #[crosstive::requires(android = "android.permission.ACCESS_NETWORK_STATE")]
    #[crosstive::platforms(android, ios, tvos)]
    async fn ip_address(&self) -> Option<String>;

    /// Whether airplane mode is on. Wi-Fi can still be connected while it
    /// is.
    #[crosstive::platforms(android)]
    async fn airplane_mode_android(&self) -> bool;

    /// The connection changed. It reports changes only: call `state` for the
    /// connection now.
    #[crosstive::requires(android = "android.permission.ACCESS_NETWORK_STATE")]
    #[crosstive::event]
    fn changed(&self) -> NetworkState;
}

/// A connection of the device.
#[crosstive::record]
pub struct NetworkState {
    /// Whether the device has a network. On iOS a network that must first
    /// be brought up, as a VPN on demand, counts as none. A network can
    /// still fail to reach the internet: see `internet_reachable`.
    pub connected: bool,
    /// Whether the system found that the network reaches the internet.
    /// `None` where the system does not say: iOS, Apple TV, and the web
    /// only know that a network is there.
    pub internet_reachable: Option<bool>,
    /// The kind of network the app's traffic uses.
    pub kind: NetworkKind,
    /// Whether data on it costs money or is limited, as on a mobile network
    /// or a personal hotspot. `None` on the web.
    pub expensive: Option<bool>,
    /// Whether the user turned on a mode that saves data: Low Data Mode on
    /// iOS, Data Saver on Android and in a browser. `None` where unknown.
    pub constrained: Option<bool>,
}

/// A kind of network.
#[crosstive::enumeration]
pub enum NetworkKind {
    /// No network.
    None,
    /// Wi-Fi.
    Wifi,
    /// A mobile network.
    Cellular,
    /// A cable.
    Ethernet,
    /// A VPN over another network.
    Vpn,
    /// Another kind, or one the system does not tell.
    Other,
}
