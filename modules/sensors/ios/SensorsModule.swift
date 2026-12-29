import CoreMotion
import CrosstiveRuntime

/// The Swift implementation of the Sensors module.
final class SensorsModule: SensorsSpec {
    private let intervals = Intervals()
    private let motionPermission = MotionPermission()
    private let motion: MotionReader

    init() {
        motion = MotionReader(intervals)
    }

    func isAvailable(sensor: Sensor) async -> Bool {
        await Self.has(sensor, motion)
    }

    func requestPermission(sensor: Sensor) async throws(SensorsError) -> SensorPermission {
        guard await Self.has(sensor, motion) else { throw .unavailable }
        switch sensor {
        case .barometer, .stepCounter:
            return try await motionPermission.request(sensor)
        case .accelerometer, .linearAcceleration, .gyroscope, .magnetometer, .attitude, .light,
            .proximity:
            return .granted
        }
    }

    func permission(sensor: Sensor) async throws(SensorsError) -> SensorPermission {
        guard await Self.has(sensor, motion) else { throw .unavailable }
        return MotionPermission.access(sensor)
    }

    func setInterval(sensor: Sensor, intervalMs: UInt32) throws(SensorsError) {
        guard intervalMs >= 10 else {
            throw .invalidInput(message: "An interval is 10 milliseconds or more.")
        }
        intervals.set(sensor, Double(intervalMs) / 1000)
        motion.intervalsChanged()
    }

    func accelerationChanged() -> AsyncStream<Reading> {
        motion.accelerations()
    }

    func linearAccelerationChanged() -> AsyncStream<Reading> {
        motion.linearAccelerations()
    }

    func rotationChanged() -> AsyncStream<Reading> {
        motion.rotations()
    }

    func magneticFieldChanged() -> AsyncStream<Reading> {
        motion.magneticFields()
    }

    func attitudeChanged() -> AsyncStream<Attitude> {
        motion.attitudes()
    }

    func pressureChanged() -> AsyncStream<Pressure> {
        AltitudeReader.pressures(intervals, motionPermission)
    }

    func stepped() -> AsyncStream<Steps> {
        StepReader.steps(motionPermission)
    }

    func proximityChanged() -> AsyncStream<Proximity> {
        ProximityReader.changes()
    }

    func stepsBetweenIOS(from: Double, to: Double) async throws(SensorsError) -> UInt32 {
        guard from.isFinite, to.isFinite, from <= to else {
            throw .invalidInput(message: "`from` is after `to`, or one is not a time.")
        }
        guard CMPedometer.isStepCountingAvailable() else { throw .unavailable }
        guard CMPedometer.authorizationStatus() == .authorized else { throw .permissionDenied }
        return try await StepReader.count(
            from: Date(timeIntervalSince1970: from / 1000),
            to: Date(timeIntervalSince1970: to / 1000))
    }

    /// The runtime ends the events; the next JavaScript starts with the intervals nobody set.
    func javaScriptStopped() {
        intervals.reset()
        motion.intervalsChanged()
    }

    private static func has(_ sensor: Sensor, _ motion: MotionReader) async -> Bool {
        switch sensor {
        case .barometer: CMAltimeter.isRelativeAltitudeAvailable()
        case .stepCounter: CMPedometer.isStepCountingAvailable()
        // iOS keeps its light sensor to itself.
        case .light: false
        case .proximity: await ProximityReader.isAvailable
        case .accelerometer, .linearAcceleration, .gyroscope, .magnetometer, .attitude:
            motion.has(sensor)
        }
    }
}

/// Seconds between two readings of each sensor, set from any thread.
final class Intervals: @unchecked Sendable {
    private let lock = NSLock()
    private var seconds: [Sensor: Double] = [:]

    subscript(sensor: Sensor) -> Double {
        lock.withLock { seconds[sensor] ?? 0.1 }
    }

    func set(_ sensor: Sensor, _ interval: Double) {
        lock.withLock { seconds[sensor] = interval }
    }

    func reset() {
        lock.withLock { seconds = [:] }
    }
}

/// Lets a reading through when the interval has passed since the last one.
struct Pace {
    private var last = -Double.infinity

    /// `time` and `interval` are in seconds. A tenth of the interval is left for jitter.
    mutating func allows(_ time: Double, _ interval: Double) -> Bool {
        guard time - last >= interval * 0.9 else { return false }
        last = time
        return true
    }
}

extension CMLogItem {
    /// When it was read, in milliseconds since 1970. `timestamp` counts from the device's start.
    var epochMilliseconds: Double {
        let age = ProcessInfo.processInfo.systemUptime - timestamp
        return (Date().timeIntervalSince1970 - age) * 1000
    }
}

extension SensorsError {
    /// What an error of Core Motion means.
    init(_ error: any Error) {
        let error = error as NSError
        let code = error.domain == CMErrorDomain ? UInt32(exactly: error.code) : nil
        switch code {
        case CMErrorMotionActivityNotAuthorized.rawValue, CMErrorNotAuthorized.rawValue:
            self = .permissionDenied
        case CMErrorMotionActivityNotAvailable.rawValue, CMErrorNotAvailable.rawValue:
            self = .unavailable
        default:
            self = .failed(message: error.localizedDescription)
        }
    }
}
