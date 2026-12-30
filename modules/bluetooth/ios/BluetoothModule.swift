import CoreBluetooth
import CrosstiveRuntime

/// The Swift implementation of the Bluetooth module, on iOS and tvOS.
final class BluetoothModule: BluetoothSpec {
    private let central: Central
    private let states = Broadcast<BluetoothState>()
    private let devices = Broadcast<FoundDevice>()
    private let disconnections = Broadcast<Disconnection>()
    private let changes = Broadcast<ValueChange>()

    init() {
        central = Central(
            states: states, found: devices, disconnections: disconnections, changes: changes)
    }

    func state() async -> BluetoothState { await central.state() }

    func requestPermission() async throws(BluetoothError) -> BluetoothPermission {
        guard await central.start() != .unsupported else { throw .unavailable }
        return CBManager.authorization == .allowedAlways ? .granted : .denied
    }

    func startScan(options: ScanOptions?) async throws(BluetoothError) {
        try await central.startScan(options?.services)
    }

    func stopScan() async { await central.stopScan() }

    func connect(device: String, options: ConnectOptions?) async throws(BluetoothError) -> [Service]
    {
        try await central.connect(device, timeoutMs: options?.timeoutMs ?? 15000)
    }

    func disconnect(device: String) async {
        await central.disconnect(device)
        await changes.delivered()
    }

    func read(value: ValueId) async throws(BluetoothError) -> Data { try await central.read(value) }

    func write(value: ValueId, data: Data) async throws(BluetoothError) {
        try await central.write(value, data)
    }

    func watch(value: ValueId) async throws(BluetoothError) {
        try await central.watch(value, true)
        await changes.delivered()
    }

    func unwatch(value: ValueId) async throws(BluetoothError) {
        try await central.watch(value, false)
        await changes.delivered()
    }

    func maxWriteLength(device: String) async throws(BluetoothError) -> UInt32 {
        try await central.maxWriteLength(device)
    }

    func signal(device: String) async throws(BluetoothError) -> Int32 {
        try await central.signal(device)
    }

    func stateChanged() -> AsyncStream<BluetoothState> {
        let stream = states.stream()
        // The manager tells of changes, and it asks nothing once the user has answered.
        if CBManager.authorization == .allowedAlways { Task { _ = await central.start() } }
        return stream
    }

    func found() -> AsyncStream<FoundDevice> { devices.stream() }
    func disconnected() -> AsyncStream<Disconnection> { disconnections.stream() }
    func valueChanged() -> AsyncStream<ValueChange> { changes.stream() }

    func javaScriptStopped() {
        central.reloads.add()
        Task { await central.stopEverything() }
    }
}
