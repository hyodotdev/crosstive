import HealthKit

/// A kind of data that is a number, in HealthKit's words.
struct Quantity {
    let type: HKQuantityType
    let unit: HKUnit
    /// HealthKit counts a percent from 0 to 1.
    var scale = 1.0

    var options: HKStatisticsOptions {
        type.aggregationStyle == .cumulative ? .cumulativeSum : .discreteAverage
    }

    func read(_ quantity: HKQuantity) -> Double { quantity.doubleValue(for: unit) * scale }

    func write(_ value: Double) -> HKQuantity { HKQuantity(unit: unit, doubleValue: value / scale) }

    func value(_ statistics: HKStatistics) -> Double? {
        (statistics.sumQuantity() ?? statistics.averageQuantity()).map(read)
    }
}

extension HealthKind {
    /// What permissions are about, with the kind itself first.
    var types: [HKSampleType] {
        switch self {
        case .sleep: [HKCategoryType(.sleepAnalysis)]
        case .workouts: [HKObjectType.workoutType()]
        // A workout counts its way as one of these. `total` tells the first.
        case .distance:
            [
                HKQuantityType(.distanceWalkingRunning), HKQuantityType(.distanceCycling),
                HKQuantityType(.distanceSwimming), HKQuantityType(.distanceDownhillSnowSports),
            ]
        default: (try? quantity).map { [$0.type] } ?? []
        }
    }

    var quantity: Quantity {
        get throws(HealthError) {
            let perMinute = HKUnit.count().unitDivided(by: .minute())
            return switch self {
            case .steps: Quantity(type: HKQuantityType(.stepCount), unit: .count())
            case .distance: Quantity(type: HKQuantityType(.distanceWalkingRunning), unit: .meter())
            case .activeEnergy:
                Quantity(type: HKQuantityType(.activeEnergyBurned), unit: .kilocalorie())
            case .floors: Quantity(type: HKQuantityType(.flightsClimbed), unit: .count())
            case .heartRate: Quantity(type: HKQuantityType(.heartRate), unit: perMinute)
            case .restingHeartRate:
                Quantity(type: HKQuantityType(.restingHeartRate), unit: perMinute)
            case .heartRateVariability:
                Quantity(
                    type: HKQuantityType(.heartRateVariabilitySDNN), unit: .secondUnit(with: .milli)
                )
            case .bloodOxygen:
                Quantity(type: HKQuantityType(.oxygenSaturation), unit: .percent(), scale: 100)
            case .respiratoryRate: Quantity(type: HKQuantityType(.respiratoryRate), unit: perMinute)
            case .bodyTemperature:
                Quantity(type: HKQuantityType(.bodyTemperature), unit: .degreeCelsius())
            case .bloodGlucose:
                Quantity(
                    type: HKQuantityType(.bloodGlucose),
                    unit: .moleUnit(with: .milli, molarMass: HKUnitMolarMassBloodGlucose)
                        .unitDivided(by: .liter()))
            case .weight: Quantity(type: HKQuantityType(.bodyMass), unit: .gramUnit(with: .kilo))
            case .height: Quantity(type: HKQuantityType(.height), unit: .meter())
            case .bodyFat:
                Quantity(type: HKQuantityType(.bodyFatPercentage), unit: .percent(), scale: 100)
            case .water: Quantity(type: HKQuantityType(.dietaryWater), unit: .liter())
            case .sleep:
                throw .invalidInput(message: "Sleep has its own calls: `sleep` and `addSleep`.")
            case .workouts:
                throw .invalidInput(
                    message: "Workouts have their own calls: `workouts` and `addWorkout`.")
            }
        }
    }
}

extension SleepKind {
    init(_ value: Int) {
        if #available(iOS 16, *) {
            switch HKCategoryValueSleepAnalysis(rawValue: value) {
            case .asleepCore:
                self = .light
                return
            case .asleepDeep:
                self = .deep
                return
            case .asleepREM:
                self = .rem
                return
            default: break
            }
        }
        switch HKCategoryValueSleepAnalysis(rawValue: value) {
        case .inBed: self = .inBed
        case .awake: self = .awake
        default: self = .asleep
        }
    }

    /// iOS 15 knows no stages.
    var value: Int {
        if #available(iOS 16, *) {
            let value: HKCategoryValueSleepAnalysis =
                switch self {
                case .inBed: .inBed
                case .awake: .awake
                case .asleep: .asleepUnspecified
                case .light: .asleepCore
                case .deep: .asleepDeep
                case .rem: .asleepREM
                }
            return value.rawValue
        }
        // The value that iOS 16 renamed to `asleepUnspecified`.
        return self == .inBed ? 0 : self == .awake ? 2 : 1
    }
}

extension WorkoutKind {
    private static let activities: [(WorkoutKind, HKWorkoutActivityType)] = [
        (.walking, .walking), (.running, .running), (.cycling, .cycling), (.hiking, .hiking),
        (.swimming, .swimming), (.rowing, .rowing), (.strength, .traditionalStrengthTraining),
        (.intervals, .highIntensityIntervalTraining), (.yoga, .yoga), (.pilates, .pilates),
        (.dancing, .socialDance), (.climbing, .climbing), (.tennis, .tennis),
        (.badminton, .badminton), (.football, .soccer), (.basketball, .basketball), (.golf, .golf),
        (.skiing, .downhillSkiing), (.martialArts, .martialArts), (.other, .other),
        // Read only: the first of a kind is what a new workout gets.
        (.strength, .functionalStrengthTraining), (.dancing, .cardioDance),
        (.skiing, .crossCountrySkiing),
    ]

    init(_ activity: HKWorkoutActivityType) {
        self = Self.activities.first { $0.1 == activity }?.0 ?? .other
    }

    var activity: HKWorkoutActivityType {
        Self.activities.first { $0.0 == self }?.1 ?? .other
    }
}

extension HKWorkoutActivityType {
    /// Ways that HealthKit does not count as walking.
    var distanceType: HKQuantityType? {
        switch self {
        case .cycling: HKQuantityType(.distanceCycling)
        case .swimming: HKQuantityType(.distanceSwimming)
        case .downhillSkiing: HKQuantityType(.distanceDownhillSnowSports)
        default: nil
        }
    }
}

extension HKWorkout {
    var distance: Double? {
        let meters = HKUnit.meter()
        guard #available(iOS 16, *) else { return totalDistance?.doubleValue(for: meters) }
        let type = workoutActivityType.distanceType ?? HKQuantityType(.distanceWalkingRunning)
        return statistics(for: type)?.sumQuantity()?.doubleValue(for: meters)
    }

    var energy: Double? {
        let calories = HKUnit.kilocalorie()
        guard #available(iOS 16, *) else { return totalEnergyBurned?.doubleValue(for: calories) }
        return statistics(for: HKQuantityType(.activeEnergyBurned))?.sumQuantity()?
            .doubleValue(for: calories)
    }
}
