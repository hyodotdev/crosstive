import CoreMotion
import UIKit

/// The user's answer about Motion & Fitness, which the step counter and the barometer need.
final class MotionPermission: @unchecked Sendable {
    private let lock = NSLock()
    /// The question on the screen, and what it ends with. A call made meanwhile waits for it.
    private var question: Task<(any Error)?, Never>?
    /// Work that waits until the app may count steps.
    private var waiting: [UUID: () -> Void] = [:]

    /// Asks when the user has not answered yet, by reading the sensor once.
    func request(_ sensor: Sensor) async throws(SensorsError) -> SensorPermission {
        let access = Self.access(sensor)
        guard access == .notAsked else {
            startWaiting()
            return access
        }
        guard await UIApplication.shared.applicationState != .background else { throw .busy }
        let failure = await ask(sensor).value
        startWaiting()
        switch failure.map(SensorsError.init) {
        case nil: return .granted
        case .permissionDenied: return .denied
        case .some(let error): throw error
        }
    }

    /// The answer so far. The other sensors need none.
    static func access(_ sensor: Sensor) -> SensorPermission {
        let status: CMAuthorizationStatus
        switch sensor {
        case .barometer: status = CMAltimeter.authorizationStatus()
        case .stepCounter: status = CMPedometer.authorizationStatus()
        case .accelerometer, .linearAcceleration, .gyroscope, .magnetometer, .attitude, .light,
            .proximity:
            return .granted
        }
        switch status {
        case .authorized: return .granted
        case .notDetermined: return .notAsked
        case .denied, .restricted: return .denied
        @unknown default: return .denied
        }
    }

    /// Runs `work` now if the app may count steps, otherwise once the user allows it.
    func whenAllowed(_ id: UUID, _ work: @escaping () -> Void) {
        lock.withLock {
            if CMPedometer.authorizationStatus() == .authorized {
                work()
            } else {
                waiting[id] = work
            }
        }
    }

    /// Drops the work `id` when it still waits, then runs `stop`.
    func cancel(_ id: UUID, _ stop: () -> Void) {
        lock.withLock {
            waiting[id] = nil
            stop()
        }
    }

    func startWaiting() {
        guard CMPedometer.authorizationStatus() == .authorized else { return }
        lock.withLock {
            for work in waiting.values {
                work()
            }
            waiting = [:]
        }
    }

    private func ask(_ sensor: Sensor) -> Task<(any Error)?, Never> {
        lock.withLock {
            if let question { return question }
            let task = Task {
                let failure =
                    sensor == .barometer ? await AltitudeReader.once() : await StepReader.once()
                lock.withLock { question = nil }
                return failure
            }
            question = task
            return task
        }
    }
}

/// The barometer. Each listener's altimeter counts the altitude from its own start.
enum AltitudeReader {
    static func pressures(
        _ intervals: Intervals, _ permission: MotionPermission
    ) -> AsyncStream<Pressure> {
        AsyncStream(bufferingPolicy: .bufferingNewest(1)) { continuation in
            // The system asks the user here when it has not yet; a refusal ends in no readings.
            guard CMAltimeter.isRelativeAltitudeAvailable() else { return }
            nonisolated(unsafe) let altimeter = CMAltimeter()
            continuation.onTermination = { _ in altimeter.stopRelativeAltitudeUpdates() }
            var pace = Pace()
            var isAllowed = false
            altimeter.startRelativeAltitudeUpdates(to: queue()) { data, _ in
                if data != nil, !isAllowed {
                    isAllowed = true
                    // The same answer allows counting steps.
                    permission.startWaiting()
                }
                // The altimeter has no interval of its own; it reads about once a second.
                guard let data, pace.allows(data.timestamp, intervals[.barometer]) else { return }
                continuation.yield(
                    Pressure(
                        // Core Motion reads kilopascals.
                        hectopascals: data.pressure.doubleValue * 10,
                        relativeAltitude: data.relativeAltitude.doubleValue,
                        at: data.epochMilliseconds))
            }
        }
    }

    /// Waits for the first reading, which comes after the user answered, or its error.
    static func once() async -> (any Error)? {
        let altimeter = CMAltimeter()
        defer { altimeter.stopRelativeAltitudeUpdates() }
        return await withCheckedContinuation { continuation in
            var answer: CheckedContinuation<(any Error)?, Never>? = continuation
            altimeter.startRelativeAltitudeUpdates(to: queue()) { _, error in
                answer?.resume(returning: error)
                answer = nil
            }
        }
    }

    private static func queue() -> OperationQueue {
        let queue = OperationQueue()
        queue.maxConcurrentOperationCount = 1
        return queue
    }
}

/// The step counter, which also counts while the app is in the background.
enum StepReader {
    /// Counts from now, or from when the user allows it.
    static func steps(_ permission: MotionPermission) -> AsyncStream<Steps> {
        AsyncStream { continuation in
            guard CMPedometer.isStepCountingAvailable() else { return }
            let id = UUID()
            nonisolated(unsafe) let pedometer = CMPedometer()
            continuation.onTermination = { _ in
                permission.cancel(id) { pedometer.stopUpdates() }
            }
            permission.whenAllowed(id) {
                var last: UInt32 = 0
                // It answers on a serial queue, first with the steps so far, which may be none.
                pedometer.startUpdates(from: Date()) { data, _ in
                    guard let count = data?.numberOfSteps.uint32Value, count > last else { return }
                    last = count
                    continuation.yield(Steps(count: count))
                }
            }
        }
    }

    static func count(from: Date, to: Date) async throws(SensorsError) -> UInt32 {
        let result = await query(from, to)
        switch result {
        case .success(let count): return count
        case .failure(let error): throw SensorsError(error)
        }
    }

    /// Reads the last second, which asks the user, and returns why it failed.
    static func once() async -> (any Error)? {
        let now = Date()
        guard case .failure(let error) = await query(now.addingTimeInterval(-1), now) else {
            return nil
        }
        return error
    }

    private static func query(_ from: Date, _ to: Date) async -> Result<UInt32, any Error> {
        let pedometer = CMPedometer()
        return await withCheckedContinuation { continuation in
            pedometer.queryPedometerData(from: from, to: to) { data, error in
                // It must live until it has answered.
                withExtendedLifetime(pedometer) {}
                if let data {
                    continuation.resume(returning: .success(data.numberOfSteps.uint32Value))
                } else {
                    let missing = NSError(
                        domain: CMErrorDomain, code: Int(CMErrorNilData.rawValue))
                    continuation.resume(returning: .failure(error ?? missing))
                }
            }
        }
    }
}
