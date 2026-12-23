import CoreMotion

/// Runs the app's one `CMMotionManager`, as Apple asks for, while an event has a listener.
///
/// The accelerometer runs alone. The other four come from device motion, which takes the
/// device's own bias out of the gyroscope and the magnetometer, as Android does.
final class MotionReader: @unchecked Sendable {
    /// The listeners of one event, and when its last reading went out.
    private struct Event<Value: Sendable> {
        let sensor: Sensor
        var listeners: [UUID: AsyncStream<Value>.Continuation] = [:]
        var pace = Pace()

        mutating func send(_ item: CMLogItem, _ interval: Double, _ value: @autoclosure () -> Value)
        {
            guard !listeners.isEmpty, pace.allows(item.timestamp, interval) else { return }
            let value = value()
            for listener in listeners.values {
                listener.yield(value)
            }
        }
    }

    private let intervals: Intervals
    private let manager = CMMotionManager()
    // Stopping a source cancels everything in its queue, so each has its own.
    private let accelerometerQueue = MotionReader.serialQueue()
    private let motionQueue = MotionReader.serialQueue()

    /// Guards everything below, and starting and stopping.
    private let lock = NSLock()
    private var acceleration = Event<Reading>(sensor: .accelerometer)
    private var linearAcceleration = Event<Reading>(sensor: .linearAcceleration)
    private var rotation = Event<Reading>(sensor: .gyroscope)
    private var magneticField = Event<Reading>(sensor: .magnetometer)
    private var attitude = Event<Attitude>(sensor: .attitude)
    private var accelerometerRuns = false
    private var motionRuns = false

    init(_ intervals: Intervals) {
        self.intervals = intervals
    }

    func has(_ sensor: Sensor) -> Bool {
        switch sensor {
        case .accelerometer: manager.isAccelerometerAvailable
        case .linearAcceleration, .gyroscope, .attitude: manager.isDeviceMotionAvailable
        case .magnetometer: manager.isDeviceMotionAvailable && manager.isMagnetometerAvailable
        case .barometer, .stepCounter, .light, .proximity: false
        }
    }

    func accelerations() -> AsyncStream<Reading> { stream(\.acceleration) }
    func linearAccelerations() -> AsyncStream<Reading> { stream(\.linearAcceleration) }
    func rotations() -> AsyncStream<Reading> { stream(\.rotation) }
    func magneticFields() -> AsyncStream<Reading> { stream(\.magneticField) }
    func attitudes() -> AsyncStream<Attitude> { stream(\.attitude) }

    func intervalsChanged() {
        lock.withLock { apply() }
    }

    /// A stream that keeps only the newest reading while JavaScript is busy.
    private func stream<Value: Sendable>(
        _ event: ReferenceWritableKeyPath<MotionReader, Event<Value>> & Sendable
    ) -> AsyncStream<Value> {
        AsyncStream(bufferingPolicy: .bufferingNewest(1)) { continuation in
            let id = UUID()
            continuation.onTermination = { [weak self] _ in
                guard let self else { return }
                self.lock.withLock {
                    self[keyPath: event].listeners[id] = nil
                    self.apply()
                }
            }
            lock.withLock {
                self[keyPath: event].listeners[id] = continuation
                apply()
            }
        }
    }

    /// Starts, stops, and paces both sources to what listens now. Called with the lock held.
    private func apply() {
        if let interval = interval(acceleration) {
            // A running source takes a new interval at once.
            manager.accelerometerUpdateInterval = interval
            if !accelerometerRuns, manager.isAccelerometerAvailable {
                accelerometerRuns = true
                manager.startAccelerometerUpdates(to: accelerometerQueue) { [weak self] data, _ in
                    if let data { self?.receive(data) }
                }
            }
        } else if accelerometerRuns {
            accelerometerRuns = false
            manager.stopAccelerometerUpdates()
        }

        let wanted = [
            interval(linearAcceleration), interval(rotation), interval(magneticField),
            interval(attitude),
        ]
        if let interval = wanted.compactMap({ $0 }).min() {
            manager.deviceMotionUpdateInterval = interval
            if !motionRuns, manager.isDeviceMotionAvailable {
                motionRuns = true
                manager.startDeviceMotionUpdates(using: Self.frame, to: motionQueue) {
                    [weak self] data, _ in
                    if let data { self?.receive(data) }
                }
            }
        } else if motionRuns {
            motionRuns = false
            manager.stopDeviceMotionUpdates()
        }
    }

    /// Seconds between two readings of an event, or `nil` when nothing listens to it.
    private func interval<Value>(_ event: Event<Value>) -> Double? {
        event.listeners.isEmpty ? nil : intervals[event.sensor]
    }

    private func receive(_ data: CMAccelerometerData) {
        lock.withLock {
            let value = data.acceleration
            acceleration.send(
                data, intervals[.accelerometer],
                Reading(x: value.x, y: value.y, z: value.z, at: data.epochMilliseconds))
        }
    }

    private func receive(_ data: CMDeviceMotion) {
        lock.withLock {
            let push = data.userAcceleration
            linearAcceleration.send(
                data, intervals[.linearAcceleration],
                Reading(x: push.x, y: push.y, z: push.z, at: data.epochMilliseconds))

            let rate = data.rotationRate
            rotation.send(
                data, intervals[.gyroscope],
                Reading(x: rate.x, y: rate.y, z: rate.z, at: data.epochMilliseconds))

            // Before the system has calibrated the compass there is no field to report.
            if data.magneticField.accuracy != .uncalibrated {
                let field = data.magneticField.field
                magneticField.send(
                    data, intervals[.magnetometer],
                    Reading(x: field.x, y: field.y, z: field.z, at: data.epochMilliseconds))
            }

            let held = data.attitude
            attitude.send(
                data, intervals[.attitude],
                Attitude(
                    pitch: held.pitch, roll: held.roll, yaw: held.yaw, at: data.epochMilliseconds))
        }
    }

    /// `z` points up and `x` anywhere. The magnetometer, where there is one, keeps `x` from drifting.
    private static var frame: CMAttitudeReferenceFrame {
        CMMotionManager.availableAttitudeReferenceFrames().contains(.xArbitraryCorrectedZVertical)
            ? .xArbitraryCorrectedZVertical : .xArbitraryZVertical
    }

    private static func serialQueue() -> OperationQueue {
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1
        return queue
    }
}
