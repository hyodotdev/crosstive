//! Spec of the Bluetooth module: declarations only.

/// Finds Bluetooth Low Energy devices, connects to them, and reads and writes
/// their values. Implemented in Swift and Kotlin, and in TypeScript on the
/// web.
#[crosstive::module(name = "Bluetooth", kind = "platform")]
pub trait Bluetooth {
    /// Whether Bluetooth can be used now. It never asks the user.
    async fn state(&self) -> Result<BluetoothState, BluetoothError>;

    /// Emits when Bluetooth is turned on or off.
    #[crosstive::event]
    fn state_changed(&self) -> BluetoothState;

    /// Asks for Bluetooth the first time and returns the user's answer. Later
    /// calls return it without asking. A browser asks in `choose_web` instead, so
    /// this returns `Granted` there.
    #[crosstive::requires(ios = "NSBluetoothAlwaysUsageDescription")]
    async fn request_permission(&self) -> Result<BluetoothPermission, BluetoothError>;

    /// Looks for devices until `stop_scan`, and gives them to `found`. A
    /// second call takes the place of the first.
    #[crosstive::platforms(android, ios, tvos)]
    async fn start_scan(&self, options: Option<ScanOptions>) -> Result<(), BluetoothError>;

    /// Ends the search. Without one, nothing happens.
    #[crosstive::platforms(android, ios, tvos)]
    async fn stop_scan(&self) -> Result<(), BluetoothError>;

    /// Emits a device that the search found, and again when it is heard again
    /// or tells something new.
    #[crosstive::platforms(android, ios, tvos)]
    #[crosstive::event]
    fn found(&self) -> FoundDevice;

    /// Shows the browser's list of devices, of which the user chooses one.
    /// Returns nothing when they closed it. Call it from a tap.
    #[crosstive::platforms(web)]
    async fn choose_web(
        &self,
        options: ChooseOptions,
    ) -> Result<Option<ChosenDevice>, BluetoothError>;

    /// Connects to a device and returns what it offers. A connected device
    /// returns it again.
    async fn connect(
        &self,
        device: String,
        options: Option<ConnectOptions>,
    ) -> Result<Vec<Service>, BluetoothError>;

    /// Ends the connection. `disconnected` does not emit for it.
    async fn disconnect(&self, device: String) -> Result<(), BluetoothError>;

    /// Emits when a connection ends without `disconnect`, such as when the
    /// device is out of reach.
    #[crosstive::event]
    fn disconnected(&self) -> Disconnection;

    /// Reads a value of a connected device.
    async fn read(&self, value: ValueId) -> Result<Vec<u8>, BluetoothError>;

    /// Writes a value of a connected device, and resolves once the device
    /// confirmed it, or once it is sent when the value takes no confirmation.
    async fn write(&self, value: ValueId, data: Vec<u8>) -> Result<(), BluetoothError>;

    /// Gives each change of a value to `value_changed`, until `unwatch` or the
    /// end of the connection.
    async fn watch(&self, value: ValueId) -> Result<(), BluetoothError>;

    /// Ends `watch`.
    async fn unwatch(&self, value: ValueId) -> Result<(), BluetoothError>;

    /// Emits when a device tells a new content of a value in `watch`.
    #[crosstive::event]
    fn value_changed(&self) -> ValueChange;

    /// How many bytes one `write` carries without being split.
    async fn max_write_length(&self, device: String) -> Result<u32, BluetoothError>;

    /// How strong the device's signal is, in dBm: about `-40` beside it and
    /// `-90` at the edge.
    #[crosstive::platforms(android, ios, tvos)]
    async fn signal(&self, device: String) -> Result<i32, BluetoothError>;
}

/// Whether Bluetooth can be used.
#[crosstive::enumeration]
pub enum BluetoothState {
    /// It can.
    On,
    /// The user turned it off.
    Off,
    /// The user did not allow it to the app.
    Denied,
    /// The user was not asked yet.
    NotAsked,
    /// The device or browser has none.
    Unavailable,
}

/// Whether the app may use Bluetooth.
#[crosstive::enumeration]
pub enum BluetoothPermission {
    /// It may.
    Granted,
    /// It may not.
    Denied,
}

/// Which devices to look for.
#[crosstive::record]
pub struct ScanOptions {
    /// Only devices that announce one of these services, as a UUID or its
    /// short form such as `180d`. All devices unless set. iOS needs them to
    /// search in the background.
    pub services: Option<Vec<String>>,
}

/// A device that is near.
#[crosstive::record]
pub struct FoundDevice {
    /// Identifies the device in the other calls. The same device has another
    /// one on another phone.
    pub id: String,
    /// The name it announces.
    pub name: Option<String>,
    /// How strong its signal is, in dBm: about `-40` beside it and `-90` at the
    /// edge.
    pub signal: i32,
    /// The services it announces, as UUIDs in lower case, short for
    /// standard ones such as `180d`.
    pub services: Vec<String>,
    /// What its maker put into the announcement, after two bytes that name the
    /// maker.
    pub manufacturer_data: Option<Vec<u8>>,
    /// Whether it takes connections.
    pub connectable: bool,
}

/// Which devices the browser's list shows.
#[crosstive::record]
pub struct ChooseOptions {
    /// Only devices that announce one of these services. All devices unless
    /// set.
    pub services: Option<Vec<String>>,
    /// Only devices whose name starts with this.
    pub name_prefix: Option<String>,
    /// Services the app uses besides those. A browser refuses the others.
    pub optional_services: Option<Vec<String>>,
}

/// The device that the user chose.
#[crosstive::record]
pub struct ChosenDevice {
    /// Identifies the device in the other calls.
    pub id: String,
    /// Its name.
    pub name: Option<String>,
}

/// How to connect.
#[crosstive::record]
pub struct ConnectOptions {
    /// Gives up after this many milliseconds. `15000` unless set.
    pub timeout_ms: Option<f64>,
}

/// A group of values of a device.
#[crosstive::record]
pub struct Service {
    /// Its UUID in lower case, short for a standard one such as `180d`.
    pub id: String,
    /// Its values.
    pub values: Vec<ValueInfo>,
}

/// A value of a service, which Bluetooth calls a characteristic.
#[crosstive::record]
pub struct ValueInfo {
    /// Its UUID in lower case, short for a standard one such as `2a37`.
    pub id: String,
    /// Whether `read` works.
    pub readable: bool,
    /// Whether `write` works.
    pub writable: bool,
    /// Whether `watch` works.
    pub watchable: bool,
}

/// Names a value of a connected device.
#[crosstive::record]
pub struct ValueId {
    /// The `id` of the device.
    pub device: String,
    /// The service, as a UUID or its short form such as `180d`.
    pub service: String,
    /// The value, as a UUID or its short form such as `2a37`.
    pub value: String,
}

/// A new content of a value.
#[crosstive::record]
pub struct ValueChange {
    /// The `id` of the device.
    pub device: String,
    /// The UUID of the service in lower case.
    pub service: String,
    /// The UUID of the value in lower case.
    pub value: String,
    /// The content.
    pub data: Vec<u8>,
}

/// A connection that ended.
#[crosstive::record]
pub struct Disconnection {
    /// The `id` of the device.
    pub device: String,
    /// Why, for logs. The text differs between platforms.
    pub message: String,
}

/// Why a Bluetooth operation failed.
#[crosstive::error]
pub enum BluetoothError {
    /// The user did not allow Bluetooth.
    PermissionDenied,
    /// Bluetooth is off.
    Off,
    /// The device or browser has no Bluetooth Low Energy.
    Unavailable,
    /// No device with this `id` was found or chosen, or it has no such value,
    /// or does not allow this with it.
    NotFound,
    /// The device is not connected.
    NotConnected,
    /// The device did not answer in time.
    TimedOut,
    /// The id of a service to look for is not a UUID.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
