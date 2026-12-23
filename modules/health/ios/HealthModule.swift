import CrosstiveRuntime
import HealthKit

/// The Swift implementation of the Health module.
final class HealthModule: HealthSpec {
    private let store = HKHealthStore()

    init() {}

    func state() async -> HealthState {
        HKHealthStore.isHealthDataAvailable() ? .available : .unavailable
    }

    func requestPermission(access: HealthAccess) async throws(HealthError) {
        try await asking {
            try await self.store.requestAuthorization(
                toShare: Set((access.write ?? []).flatMap(\.types)),
                read: Set((access.read ?? []).flatMap(\.types)))
        }
    }

    func permission(kind: HealthKind, access: HealthAccessKind) async throws(HealthError)
        -> HealthPermission
    {
        guard access == .write else {
            let status = try await asking {
                try await self.store.statusForAuthorizationRequest(
                    toShare: [], read: Set(kind.types))
            }
            return status == .shouldRequest ? .notAsked : .unknown
        }
        return switch store.authorizationStatus(for: kind.types[0]) {
        case .sharingAuthorized: .granted
        case .sharingDenied: .denied
        default: .notAsked
        }
    }

    // MARK: Numbers

    func total(kind: HealthKind, range: HealthRange) async throws(HealthError) -> Double? {
        let quantity = try kind.quantity
        let statistics = try await query { done in
            HKStatisticsQuery(
                quantityType: quantity.type, quantitySamplePredicate: range.predicate,
                options: quantity.options
            ) { _, statistics, error in done(statistics, error) }
        }
        return statistics.flatMap(quantity.value)
    }

    func totals(kind: HealthKind, range: HealthRange, every: HealthPeriod)
        async throws(HealthError) -> [HealthTotal]
    {
        let quantity = try kind.quantity
        guard range.from < range.to else { return [] }
        let start = every.start(of: range.from)
        let collection = try await query { done in
            let query = HKStatisticsCollectionQuery(
                quantityType: quantity.type, quantitySamplePredicate: range.predicate,
                options: quantity.options, anchorDate: start, intervalComponents: every.length)
            query.initialResultsHandler = { done($1, $2) }
            return query
        }
        var totals: [HealthTotal] = []
        // The last part ends after the time, and the first may start before it.
        collection?.enumerateStatistics(from: start, to: range.to) { statistics, _ in
            guard statistics.startDate < range.to else { return }
            totals.append(
                HealthTotal(
                    start: max(statistics.startDate, range.from).milliseconds,
                    end: min(statistics.endDate, range.to).milliseconds,
                    value: quantity.value(statistics)))
        }
        return totals
    }

    func samples(kind: HealthKind, range: HealthRange, limit: UInt32?) async throws(HealthError)
        -> [HealthSample]
    {
        let quantity = try kind.quantity
        return try await samples(of: quantity.type, range, newestFirst: true, limit: limit).map {
            (sample: HKQuantitySample) in
            HealthSample(
                id: sample.uuid.uuidString, start: sample.startDate.milliseconds,
                end: sample.endDate.milliseconds, value: quantity.read(sample.quantity),
                source: sample.sourceRevision.source.bundleIdentifier)
        }
    }

    func add(kind: HealthKind, samples: [NewHealthSample]) async throws(HealthError) -> [String] {
        let quantity = try kind.quantity
        let objects = try samples.map { sample throws(HealthError) in
            HKQuantitySample(
                type: quantity.type, quantity: quantity.write(sample.value),
                start: Date(milliseconds: sample.start),
                end: try end(sample.end ?? sample.start, after: sample.start))
        }
        guard !objects.isEmpty else { return [] }
        try await asking { try await self.store.save(objects) }
        return objects.map(\.uuid.uuidString)
    }

    func remove(kind: HealthKind, ids: [String]) async throws(HealthError) {
        let ids = Set(ids.compactMap(UUID.init(uuidString:)))
        guard !ids.isEmpty else { return }
        // The system deletes only what this app added, and fails without any.
        let mine = NSCompoundPredicate(andPredicateWithSubpredicates: [
            HKQuery.predicateForObjects(with: ids),
            HKQuery.predicateForObjects(from: .default()),
        ])
        _ = try await asking {
            try await self.store.deleteObjects(of: kind.types[0], predicate: mine)
        }
    }

    // MARK: Sleep

    func sleep(range: HealthRange) async throws(HealthError) -> [SleepStage] {
        try await samples(of: HKCategoryType(.sleepAnalysis), range, newestFirst: false, limit: nil)
            .map {
                (sample: HKCategorySample) in
                SleepStage(
                    kind: SleepKind(sample.value), start: sample.startDate.milliseconds,
                    end: sample.endDate.milliseconds,
                    source: sample.sourceRevision.source.bundleIdentifier)
            }
    }

    func addSleep(stages: [NewSleepStage]) async throws(HealthError) {
        let objects = try stages.map { stage throws(HealthError) in
            HKCategorySample(
                type: HKCategoryType(.sleepAnalysis), value: stage.kind.value,
                start: Date(milliseconds: stage.start), end: try end(stage.end, after: stage.start))
        }
        guard !objects.isEmpty else { return }
        try await asking { try await self.store.save(objects) }
    }

    // MARK: Workouts

    func workouts(range: HealthRange) async throws(HealthError) -> [Workout] {
        try await samples(of: .workoutType(), range, newestFirst: true, limit: nil).map {
            (workout: HKWorkout) in
            Workout(
                id: workout.uuid.uuidString, kind: WorkoutKind(workout.workoutActivityType),
                start: workout.startDate.milliseconds, end: workout.endDate.milliseconds,
                distance: workout.distance, energy: workout.energy,
                source: workout.sourceRevision.source.bundleIdentifier)
        }
    }

    func addWorkout(workout: NewWorkout) async throws(HealthError) -> String {
        let start = Date(milliseconds: workout.start)
        let end = try end(workout.end, after: workout.start)
        let configuration = HKWorkoutConfiguration()
        configuration.activityType = workout.kind.activity
        var samples: [HKSample] = []
        for (value, kind) in [
            (workout.distance, HealthKind.distance), (workout.energy, .activeEnergy),
        ] {
            guard let value, let quantity = try? kind.quantity else { continue }
            let type =
                kind == .distance
                ? workout.kind.activity.distanceType ?? quantity.type : quantity.type
            samples.append(
                HKQuantitySample(
                    type: type, quantity: quantity.write(value), start: start, end: end))
        }
        return try await asking {
            let builder = HKWorkoutBuilder(
                healthStore: self.store, configuration: configuration, device: .local())
            do {
                try await builder.beginCollection(at: start)
                if !samples.isEmpty { try await builder.addSamples(samples) }
                try await builder.endCollection(at: end)
                guard let saved = try await builder.finishWorkout() else {
                    throw HealthError.locked
                }
                return saved.uuid.uuidString
            } catch {
                builder.discardWorkout()
                throw error
            }
        }
    }

    // MARK: Asking the system

    private func samples<Sample: HKSample>(
        of type: HKSampleType, _ range: HealthRange, newestFirst: Bool, limit: UInt32?
    ) async throws(HealthError) -> [Sample] {
        let order = NSSortDescriptor(
            key: HKSampleSortIdentifierStartDate, ascending: !newestFirst)
        let samples = try await query { done in
            HKSampleQuery(
                sampleType: type, predicate: range.predicate,
                limit: limit.map(Int.init) ?? HKObjectQueryNoLimit, sortDescriptors: [order]
            ) { _, samples, error in done(samples, error) }
        }
        return samples as? [Sample] ?? []
    }

    /// Runs a query, whose result is nothing when there is no data.
    private func query<Value>(
        _ make: (@escaping @Sendable (Value?, (any Error)?) -> Void) -> HKQuery
    ) async throws(HealthError) -> Value? {
        guard HKHealthStore.isHealthDataAvailable() else { throw .unsupported }
        let result: Result<Unchecked<Value?>, HealthError> = await withCheckedContinuation {
            continuation in
            store.execute(
                make { value, error in
                    if let error, (error as? HKError)?.code != .errorNoData {
                        continuation.resume(returning: .failure(HealthError(error)))
                    } else {
                        continuation.resume(returning: .success(Unchecked(value: value)))
                    }
                })
        }
        return try result.get().value
    }

    private func asking<Value: Sendable>(_ work: () async throws -> Value)
        async throws(HealthError) -> Value
    {
        guard HKHealthStore.isHealthDataAvailable() else { throw .unsupported }
        do { return try await work() } catch { throw HealthError(error) }
    }

    /// The system ends the app for a sample that ends before it starts.
    private func end(_ end: Double, after start: Double) throws(HealthError) -> Date {
        guard end >= start else { throw .failed(message: "The end is before the start.") }
        return Date(milliseconds: end)
    }
}

/// What HealthKit gives to one handler, which nothing changes after.
private struct Unchecked<Value>: @unchecked Sendable { let value: Value }

extension HealthError {
    fileprivate init(_ error: any Error) {
        self =
            switch (error as? HKError)?.code {
            case .errorHealthDataUnavailable, .errorHealthDataRestricted: .unsupported
            // Also what the system says without the app's capability.
            case .errorAuthorizationDenied where error.localizedDescription.contains("entitlement"):
                .notConfigured(message: error.localizedDescription)
            case .errorAuthorizationDenied, .errorAuthorizationNotDetermined: .permissionDenied
            case .errorDatabaseInaccessible: .locked
            default: error as? HealthError ?? .failed(message: error.localizedDescription)
            }
    }
}

extension Date {
    fileprivate init(milliseconds: Double) { self.init(timeIntervalSince1970: milliseconds / 1000) }
    fileprivate var milliseconds: Double { (timeIntervalSince1970 * 1000).rounded() }
}

extension HealthRange {
    fileprivate var from: Date { Date(milliseconds: start) }
    fileprivate var to: Date { end.map(Date.init(milliseconds:)) ?? .now }
    fileprivate var predicate: NSPredicate {
        HKQuery.predicateForSamples(withStart: from, end: to, options: .strictStartDate)
    }
}

extension HealthPeriod {
    fileprivate var length: DateComponents {
        switch self {
        case .hour: DateComponents(hour: 1)
        case .day: DateComponents(day: 1)
        case .week: DateComponents(day: 7)
        case .month: DateComponents(month: 1)
        }
    }

    fileprivate func start(of date: Date) -> Date {
        let calendar = Calendar.current
        guard self == .hour else { return calendar.startOfDay(for: date) }
        return calendar.dateInterval(of: .hour, for: date)?.start ?? date
    }
}
