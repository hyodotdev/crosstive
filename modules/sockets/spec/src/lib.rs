//! Spec of the Sockets module: declarations only.

/// Talks to devices and servers that do not speak HTTP, such as printers,
/// sensors, and MQTT brokers: TCP, with TLS if you like, and UDP. Implemented
/// in Swift with the Network framework, and in Kotlin.
#[crosstive::module(name = "Sockets", kind = "platform", platforms(android, ios, tvos))]
pub trait Sockets {
    /// Opens a TCP connection.
    async fn connect(
        &self,
        host: String,
        port: u16,
        options: Option<ConnectOptions>,
    ) -> Result<Connection, SocketsError>;

    /// The next bytes that came over a connection, as many as are there. Waits
    /// for them, and returns `None` once the other side has sent everything, or
    /// after `close`. Bytes wait in the system until you read them. Await one
    /// `read` before the next.
    async fn read(&self, id: String) -> Result<Option<Vec<u8>>, SocketsError>;

    /// Sends bytes, after those of earlier calls. On iOS before 18 only when
    /// the app awaited them. Resolves once the system has
    /// taken them, so awaiting it does not send faster than the network.
    async fn write(&self, id: String, data: Vec<u8>) -> Result<(), SocketsError>;

    /// Tells the other side that nothing more comes. Reading goes on.
    async fn finish(&self, id: String) -> Result<(), SocketsError>;

    /// Waits for TCP connections from other devices. `port` is free to choose
    /// from `1024`; when left out, the system picks one.
    async fn listen(&self, port: Option<u16>) -> Result<Endpoint, SocketsError>;

    /// The next device that connected to what `listen` opened. Waits for it,
    /// and returns `None` once `close` ended the listening.
    async fn accept(&self, id: String) -> Result<Option<Connection>, SocketsError>;

    /// Opens a UDP socket, to send and receive single messages.
    async fn open_udp(&self, options: Option<UdpOptions>) -> Result<Endpoint, SocketsError>;

    /// Sends one message over UDP. It may get lost on its way, which nobody
    /// tells. More than about 1400 bytes often do.
    async fn send(
        &self,
        id: String,
        data: Vec<u8>,
        host: String,
        port: u16,
    ) -> Result<(), SocketsError>;

    /// The next message that came over UDP. Waits for it, and returns `None`
    /// once `close` ended the socket.
    async fn receive(&self, id: String) -> Result<Option<Datagram>, SocketsError>;

    /// Closes a connection, a listener, or a UDP socket, and ends the calls that
    /// wait for it. Closing one that is closed does nothing.
    async fn close(&self, id: String);
}

/// How to open a connection.
#[crosstive::record]
pub struct ConnectOptions {
    /// Encrypts with TLS, and checks the server's certificate as a browser
    /// does. Not unless set.
    pub secure: Option<bool>,
    /// How long to try, in milliseconds. `30000` unless set.
    pub timeout_ms: Option<f64>,
}

/// An open TCP connection.
#[crosstive::record]
pub struct Connection {
    /// Names the connection for the other members.
    pub id: String,
    /// The IP address of the other side.
    pub host: String,
    /// The port of the other side.
    pub port: u16,
}

/// Something that waits for other devices.
#[crosstive::record]
pub struct Endpoint {
    /// Names it for the other members.
    pub id: String,
    /// The port of this device that others send to.
    pub port: u16,
}

/// How to open a UDP socket.
#[crosstive::record]
pub struct UdpOptions {
    /// The port to receive on. The system picks one when left out, which is
    /// right for an app that sends first.
    pub port: Option<u16>,
    /// Whether it may send to every device of the network, such as to
    /// `255.255.255.255`. Not unless set. iOS also wants Apple's multicast
    /// entitlement.
    pub broadcast: Option<bool>,
    /// The address of a multicast group to receive from, such as
    /// `239.255.255.250`. iOS also wants Apple's multicast entitlement.
    pub group: Option<String>,
}

/// One message that came over UDP.
#[crosstive::record]
pub struct Datagram {
    /// The message.
    pub data: Vec<u8>,
    /// The IP address of the sender.
    pub host: String,
    /// The port of the sender, to answer to.
    pub port: u16,
}

/// Why a Sockets operation failed.
#[crosstive::error]
pub enum SocketsError {
    /// This platform has no sockets.
    Unavailable,
    /// There is no device with this name or address, or no network.
    Network {
        /// What the system reported.
        message: String,
    },
    /// The device is there, but nothing listens on the port.
    Refused,
    /// The other side did not answer in time.
    TimedOut,
    /// The server's certificate is not trusted, or it speaks no TLS.
    Untrusted {
        /// What the system reported.
        message: String,
    },
    /// Another app, or this one, uses the port.
    PortInUse,
    /// The system or the user does not let the app do this, such as when the
    /// user said no to the local network on iOS.
    PermissionDenied {
        /// What the system reported.
        message: String,
    },
    /// The connection broke, or `close` was called before.
    Closed,
    /// The operating system reported another failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
