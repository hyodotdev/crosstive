import CoreBluetooth
import CrosstiveRuntime

private typealias Answer<Value: Sendable> = CheckedContinuation<
    Result<Value, BluetoothError>, Never
>

/// The app's side of every connection. The system calls it on the main thread.
@MainActor
final class Central: NSObject {
    private let states: Broadcast<BluetoothState>
    private let found: Broadcast<FoundDevice>
    private let disconnections: Broadcast<Disconnection>
    private let changes: Broadcast<ValueChange>

    /// Making it asks the user, so it waits until it is needed.
    private var manager: CBCentralManager?
    private var starting: [CheckedContinuation<Void, Never>] = []
    /// What the system said last. Its first word after the start is no change.
    private var lastState: BluetoothState?
    /// The system lets go of a device that nobody holds.
    private var devices: [UUID: CBPeripheral] = [:]
    private var connections: [UUID: Connection] = [:]
    /// The calls that end a scan, a connection, or everything, for one that still waits for the system.
    private let scanStops = Stops()
    private var disconnects: [UUID: Stops] = [:]
    nonisolated let reloads = Stops()
    private var isScanning = false
    /// What `found` told of a device, without its signal, and when.
    private var told: [UUID: (device: FoundDevice, time: TimeInterval)] = [:]

    nonisolated init(
        states: Broadcast<BluetoothState>, found: Broadcast<FoundDevice>,
        disconnections: Broadcast<Disconnection>, changes: Broadcast<ValueChange>
    ) {
        self.states = states
        self.found = found
        self.disconnections = disconnections
        self.changes = changes
    }

    /// Returns the system's state, once the user has answered.
    @discardableResult
    func start() async -> CBManagerState {
        let manager = manager ?? makeManager()
        if manager.state == .unknown || manager.state == .resetting {
            await withCheckedContinuation { starting.append($0) }
        }
        return manager.state
    }

    private func makeManager() -> CBCentralManager {
        // The app tells the user about Bluetooth that is off, in its own words.
        let manager = CBCentralManager(
            delegate: self, queue: .main, options: [CBCentralManagerOptionShowPowerAlertKey: false])
        self.manager = manager
        return manager
    }

    func state() async -> BluetoothState {
        switch CBManager.authorization {
        case .notDetermined: return .notAsked
        case .denied, .restricted: return .denied
        default: break
        }
        return await start().told
    }

    private func ready() async throws(BluetoothError) -> CBCentralManager {
        guard CBManager.authorization == .allowedAlways else { throw .permissionDenied }
        await start()
        guard let manager else { throw .off }
        switch manager.state {
        case .poweredOn: return manager
        case .unsupported: throw .unavailable
        case .unauthorized: throw .permissionDenied
        default: throw .off
        }
    }

    // MARK: Finding

    func startScan(_ services: [String]?) async throws(BluetoothError) {
        if let wrong = services?.first(where: { CBUUID(checked: $0) == nil }) {
            throw .invalidInput(message: "`\(wrong)` is not a UUID.")
        }
        let call = CallOrder.current
        let manager = try await ready()
        guard !reloads.came(after: call), !scanStops.came(after: call) else { return }
        told = [:]
        isScanning = true
        manager.scanForPeripherals(
            withServices: services?.compactMap(CBUUID.init(checked:)),
            options: [CBCentralManagerScanOptionAllowDuplicatesKey: true])
    }

    func stopScan() async {
        scanStops.add()
        await endScan()
    }

    private func endScan() async {
        isScanning = false
        if manager?.state == .poweredOn { manager?.stopScan() }
        await found.delivered()
    }

    // MARK: Connecting

    func connect(_ device: String, timeoutMs: Double) async throws(BluetoothError) -> [Service] {
        let call = CallOrder.current
        let manager = try await ready()
        guard let id = UUID(uuidString: device),
            let peripheral = devices[id]
                ?? manager.retrievePeripherals(withIdentifiers: [id]).first
        else { throw .notFound }
        guard !reloads.came(after: call), disconnects[id]?.came(after: call) != true else {
            throw .notConnected
        }
        devices[id] = peripheral
        if let connection = connections[id], connection.isReady { return connection.services }
        return try await withCheckedContinuation { answer in
            if let connection = connections[id] { return connection.opening.append(answer) }
            let connection = Connection(peripheral, changes: changes)
            connections[id] = connection
            connection.opening.append(answer)
            connection.failed = { [weak self] error in
                self?.end(id, .failed(message: error.localizedDescription))
            }
            manager.connect(peripheral)
            // NaN is not above 0, so it ends the wait at once.
            let milliseconds = timeoutMs > 0 ? min(timeoutMs, 1e12) : 0
            connection.timer = Task { [weak self] in
                try? await Task.sleep(nanoseconds: UInt64(milliseconds * 1e6))
                if !Task.isCancelled { self?.end(id, .timedOut) }
            }
        }.get()
    }

    func disconnect(_ device: String) {
        guard let id = UUID(uuidString: device) else { return }
        disconnects[id, default: Stops()].add()
        end(id, .notConnected)
    }

    /// Ends a connection from this side, which `disconnected` does not tell.
    private func end(_ id: UUID, _ error: BluetoothError) {
        guard let connection = connections.removeValue(forKey: id) else { return }
        manager?.cancelPeripheralConnection(connection.peripheral)
        connection.close(error)
    }

    func stopEverything() async {
        await endScan()
        for id in Array(connections.keys) { end(id, .notConnected) }
    }

    // MARK: Values

    private func connection(_ device: String) throws(BluetoothError) -> Connection {
        guard let id = UUID(uuidString: device), let connection = connections[id],
            connection.isReady
        else { throw .notConnected }
        return connection
    }

    func read(_ value: ValueId) async throws(BluetoothError) -> Data {
        try await connection(value.device).read(value)
    }

    func write(_ value: ValueId, _ data: Data) async throws(BluetoothError) {
        try await connection(value.device).write(value, data)
    }

    func watch(_ value: ValueId, _ isOn: Bool) async throws(BluetoothError) {
        try await connection(value.device).watch(value, isOn)
    }

    func maxWriteLength(_ device: String) throws(BluetoothError) -> UInt32 {
        UInt32(try connection(device).peripheral.maximumWriteValueLength(for: .withoutResponse))
    }

    func signal(_ device: String) async throws(BluetoothError) -> Int32 {
        try await connection(device).signal()
    }
}

extension Central: @preconcurrency CBCentralManagerDelegate {
    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        if central.state != .unknown, central.state != .resetting {
            for waiting in starting { waiting.resume() }
            starting = []
            let state = central.state.told
            if lastState != nil, state != lastState { states.send(state) }
            lastState = state
        }
        guard central.state != .poweredOn else { return }
        // The system forgets every connection without a word.
        for (id, connection) in connections { lost(id, connection, "Bluetooth was turned off.") }
        // It keeps the devices only while Bluetooth is no more than off.
        if central.state != .poweredOff { devices = [:] }
    }

    func centralManager(
        _ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
        advertisementData data: [String: Any], rssi: NSNumber
    ) {
        // iOS still hands over what it found before the search ended.
        guard isScanning else { return }
        let id = peripheral.identifier
        devices[id] = peripheral
        let services = data[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []
        let device = FoundDevice(
            id: id.uuidString,
            name: data[CBAdvertisementDataLocalNameKey] as? String ?? peripheral.name,
            // 127 stands for a signal that could not be measured.
            signal: rssi.int32Value == 127 ? -100 : rssi.int32Value,
            services: services.map(\.text),
            manufacturerData: data[CBAdvertisementDataManufacturerDataKey] as? Data,
            connectable: data[CBAdvertisementDataIsConnectable] as? Bool ?? false
        )
        var known = device
        known.signal = 0
        // Devices announce themselves many times a second.
        let now = ProcessInfo.processInfo.systemUptime
        if let last = told[id], last.device == known, now - last.time < 1 { return }
        told[id] = (known, now)
        found.send(device)
    }

    func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        connections[peripheral.identifier]?.open()
    }

    func centralManager(
        _ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: (any Error)?
    ) {
        let message = error?.localizedDescription ?? "The device refused the connection."
        connections.removeValue(forKey: peripheral.identifier)?.close(.failed(message: message))
    }

    func centralManager(
        _ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral,
        error: (any Error)?
    ) {
        // One that this app ended has no error, and may be followed by the next already.
        guard let connection = connections[peripheral.identifier],
            error != nil || connection.isReady
        else { return }
        lost(
            peripheral.identifier, connection,
            error?.localizedDescription ?? "The device ended the connection.")
    }

    private func lost(_ id: UUID, _ connection: Connection, _ message: String) {
        connections[id] = nil
        let wasReady = connection.isReady
        connection.close(wasReady ? .notConnected : .failed(message: message))
        if wasReady { disconnections.send(Disconnection(device: id.uuidString, message: message)) }
    }
}

/// A device that is connected or about to be, and the calls that wait for it.
@MainActor
private final class Connection: NSObject {
    let peripheral: CBPeripheral
    var opening: [Answer<[Service]>] = []
    var timer: Task<Void, Never>?
    /// Called when the device does not tell what it has.
    var failed: ((any Error) -> Void)?
    private(set) var isReady = false

    private let changes: Broadcast<ValueChange>
    private var undiscovered = 0
    // The answers to one value come in the order of the calls.
    private var reads: [CBCharacteristic: [Answer<Data>]] = [:]
    private var writes: [CBCharacteristic: [Answer<Void>]] = [:]
    private var watches: [CBCharacteristic: [Answer<Void>]] = [:]
    private var signals: [Answer<Int32>] = []
    private var room: [CheckedContinuation<Void, Never>] = []

    init(_ peripheral: CBPeripheral, changes: Broadcast<ValueChange>) {
        self.peripheral = peripheral
        self.changes = changes
        super.init()
        peripheral.delegate = self
    }

    var services: [Service] {
        (peripheral.services ?? []).map { service in
            Service(
                id: service.uuid.text,
                values: (service.characteristics ?? []).map {
                    ValueInfo(
                        id: $0.uuid.text,
                        readable: $0.properties.contains(.read),
                        writable: !$0.properties.isDisjoint(with: [.write, .writeWithoutResponse]),
                        watchable: !$0.properties.isDisjoint(with: [.notify, .indicate])
                    )
                }
            )
        }
    }

    func open() { peripheral.discoverServices(nil) }

    private func finishOpening() {
        timer?.cancel()
        isReady = true
        for answer in opening { answer.resume(returning: .success(services)) }
        opening = []
    }

    /// Fails every call that waits.
    func close(_ error: BluetoothError) {
        timer?.cancel()
        isReady = false
        for answer in opening { answer.resume(returning: .failure(error)) }
        for answer in reads.values.joined() { answer.resume(returning: .failure(error)) }
        for answer in writes.values.joined() { answer.resume(returning: .failure(error)) }
        for answer in watches.values.joined() { answer.resume(returning: .failure(error)) }
        for answer in signals { answer.resume(returning: .failure(error)) }
        for waiting in room { waiting.resume() }
        (opening, reads, writes, watches, signals, room) = ([], [:], [:], [:], [], [])
    }

    private func characteristic(
        _ value: ValueId, _ properties: CBCharacteristicProperties
    ) throws(BluetoothError) -> CBCharacteristic {
        guard let service = CBUUID(checked: value.service), let id = CBUUID(checked: value.value),
            let characteristic = peripheral.services?.first(where: { $0.uuid == service })?
                .characteristics?.first(where: { $0.uuid == id }),
            !characteristic.properties.isDisjoint(with: properties)
        else { throw .notFound }
        return characteristic
    }

    func read(_ value: ValueId) async throws(BluetoothError) -> Data {
        let characteristic = try characteristic(value, .read)
        return try await withCheckedContinuation {
            reads[characteristic, default: []].append($0)
            peripheral.readValue(for: characteristic)
        }.get()
    }

    func write(_ value: ValueId, _ data: Data) async throws(BluetoothError) {
        let characteristic = try characteristic(value, [.write, .writeWithoutResponse])
        if characteristic.properties.contains(.write) {
            return try await withCheckedContinuation {
                writes[characteristic, default: []].append($0)
                peripheral.writeValue(data, for: characteristic, type: .withResponse)
            }.get()
        }
        // The system drops what comes while its queue is full.
        while !peripheral.canSendWriteWithoutResponse, isReady {
            await withCheckedContinuation { room.append($0) }
        }
        guard isReady else { throw .notConnected }
        peripheral.writeValue(data, for: characteristic, type: .withoutResponse)
    }

    func watch(_ value: ValueId, _ isOn: Bool) async throws(BluetoothError) {
        let characteristic = try characteristic(value, [.notify, .indicate])
        try await withCheckedContinuation {
            watches[characteristic, default: []].append($0)
            peripheral.setNotifyValue(isOn, for: characteristic)
        }.get()
    }

    func signal() async throws(BluetoothError) -> Int32 {
        try await withCheckedContinuation {
            signals.append($0)
            peripheral.readRSSI()
        }.get()
    }
}

extension Connection: @preconcurrency CBPeripheralDelegate {
    func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: (any Error)?) {
        if let error {
            failed?(error)
            return
        }
        let services = peripheral.services ?? []
        undiscovered = services.count
        if services.isEmpty { return finishOpening() }
        for service in services { peripheral.discoverCharacteristics(nil, for: service) }
    }

    func peripheral(
        _ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService,
        error: (any Error)?
    ) {
        if let error {
            failed?(error)
            return
        }
        undiscovered -= 1
        if undiscovered == 0 { finishOpening() }
    }

    func peripheral(
        _ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic,
        error: (any Error)?
    ) {
        if let answer = reads.takeFirst(characteristic) {
            answer.resume(returning: result(characteristic.value ?? Data(), error))
        } else if error == nil, let service = characteristic.service {
            changes.send(
                ValueChange(
                    device: peripheral.identifier.uuidString, service: service.uuid.text,
                    value: characteristic.uuid.text, data: characteristic.value ?? Data()))
        }
    }

    func peripheral(
        _ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic,
        error: (any Error)?
    ) {
        writes.takeFirst(characteristic)?.resume(returning: result((), error))
    }

    func peripheral(
        _ peripheral: CBPeripheral, didUpdateNotificationStateFor characteristic: CBCharacteristic,
        error: (any Error)?
    ) {
        watches.takeFirst(characteristic)?.resume(returning: result((), error))
    }

    func peripheral(
        _ peripheral: CBPeripheral, didReadRSSI rssi: NSNumber, error: (any Error)?
    ) {
        guard !signals.isEmpty else { return }
        signals.removeFirst().resume(returning: result(rssi.int32Value, error))
    }

    func peripheralIsReady(toSendWriteWithoutResponse peripheral: CBPeripheral) {
        for waiting in room { waiting.resume() }
        room = []
    }

    private func result<Value>(_ value: Value, _ error: (any Error)?) -> Result<
        Value, BluetoothError
    > {
        error.map { .failure(.failed(message: $0.localizedDescription)) } ?? .success(value)
    }
}

extension Dictionary {
    fileprivate mutating func takeFirst<Item>(_ key: Key) -> Item? where Value == [Item] {
        guard let items = self[key], !items.isEmpty else { return nil }
        return self[key]?.removeFirst()
    }
}

extension CBUUID {
    /// Nothing for a text that is no UUID, for which the system would end the app.
    fileprivate convenience init?(checked text: String) {
        let isShort = [4, 8].contains(text.count) && text.allSatisfy(\.isHexDigit)
        guard isShort || UUID(uuidString: text) != nil else { return nil }
        self.init(string: text)
    }

    /// In lower case, and short for the ones that the Bluetooth standard defines.
    fileprivate var text: String { uuidString.lowercased() }
}

extension CBManagerState {
    fileprivate var told: BluetoothState {
        switch self {
        case .poweredOn: .on
        case .unauthorized: .denied
        case .unsupported: .unavailable
        default: .off
        }
    }
}
