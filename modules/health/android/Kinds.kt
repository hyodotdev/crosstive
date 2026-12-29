package io.github.hyodotdev.crosstive.health

import androidx.health.connect.client.aggregate.AggregateMetric
import androidx.health.connect.client.aggregate.AggregationResult
import androidx.health.connect.client.permission.HealthPermission as Permission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.BloodGlucoseRecord
import androidx.health.connect.client.records.BodyFatRecord
import androidx.health.connect.client.records.BodyTemperatureRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.FloorsClimbedRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.HeartRateVariabilityRmssdRecord
import androidx.health.connect.client.records.HeightRecord
import androidx.health.connect.client.records.HydrationRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.RespiratoryRateRecord
import androidx.health.connect.client.records.RestingHeartRateRecord
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.units.BloodGlucose
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Length
import androidx.health.connect.client.units.Mass
import androidx.health.connect.client.units.Percentage
import androidx.health.connect.client.units.Temperature
import androidx.health.connect.client.units.Volume
import java.time.Instant
import kotlin.math.roundToLong
import kotlin.reflect.KClass

/** What Health Connect adds up or averages by itself. */
internal class Metric<T : Any>(val metric: AggregateMetric<T>, private val read: (T) -> Double) {
    val value: (AggregationResult) -> Double? = { result -> result[metric]?.let(read) }
}

/** A kind of data that is a number, in Health Connect's words. */
internal class Quantity<T : Record>(
    val type: KClass<T>,
    /** Whether it adds up over a time, so a record needs one. */
    val isPeriod: Boolean,
    /** Without one, the module reads the records and averages them. */
    val metric: Metric<*>?,
    private val times: (T) -> Pair<Instant, Instant>,
    /** The measurements in a record: most hold one. */
    private val values: (T) -> List<Pair<Instant?, Double>>,
    private val make: (Double, Instant, Instant) -> T,
    /** Whether a record holds many measurements. */
    val isSeries: Boolean = false
) {
    fun record(value: Double, start: Instant, end: Instant): Record = make(value, start, end)

    @Suppress("UNCHECKED_CAST")
    fun samples(record: Record): List<HealthSample> {
        val (start, end) = times(record as T)
        return values(record).map { (time, value) ->
            HealthSample(
                id = record.metadata.id,
                start = (time ?: start).milliseconds,
                end = (time ?: end).milliseconds,
                value = value,
                source = record.metadata.dataOrigin.packageName
            )
        }
    }

    @Suppress("UNCHECKED_CAST")
    fun time(record: Record): Instant = times(record as T).first

    fun average(records: List<Record>): Double? =
        records.flatMap(::samples).map { it.value }.takeIf { it.isNotEmpty() }?.average()
}

private fun <T : Record> moment(
    type: KClass<T>,
    metric: Metric<*>?,
    time: (T) -> Instant,
    value: (T) -> Double,
    make: (Double, Instant) -> T
) = Quantity(
    type = type,
    isPeriod = false,
    metric = metric,
    times = { time(it) to time(it) },
    values = { listOf(null to value(it)) },
    make = { number, start, _ -> make(number, start) }
)

private fun <T : Record> period(
    type: KClass<T>,
    metric: Metric<*>,
    times: (T) -> Pair<Instant, Instant>,
    value: (T) -> Double,
    make: (Double, Instant, Instant) -> T
) = Quantity(type, isPeriod = true, metric, times, { listOf(null to value(it)) }, make)

private fun note() = Metadata.unknownRecordingMethod()

private val STEPS = period(
    StepsRecord::class,
    Metric(StepsRecord.COUNT_TOTAL) { it.toDouble() },
    { it.startTime to it.endTime },
    { it.count.toDouble() }
) { value, start, end -> StepsRecord(start, start.offset, end, end.offset, value.roundToLong(), note()) }

private val DISTANCE = period(
    DistanceRecord::class,
    Metric(DistanceRecord.DISTANCE_TOTAL) { it.inMeters },
    { it.startTime to it.endTime },
    { it.distance.inMeters }
) { value, start, end ->
    DistanceRecord(start, start.offset, end, end.offset, Length.meters(value), note())
}

private val ACTIVE_ENERGY = period(
    ActiveCaloriesBurnedRecord::class,
    Metric(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL) { it.inKilocalories },
    { it.startTime to it.endTime },
    { it.energy.inKilocalories }
) { value, start, end ->
    ActiveCaloriesBurnedRecord(start, start.offset, end, end.offset, Energy.kilocalories(value), note())
}

private val FLOORS = period(
    FloorsClimbedRecord::class,
    Metric(FloorsClimbedRecord.FLOORS_CLIMBED_TOTAL) { it },
    { it.startTime to it.endTime },
    { it.floors }
) { value, start, end -> FloorsClimbedRecord(start, start.offset, end, end.offset, value, note()) }

private val WATER = period(
    HydrationRecord::class,
    Metric(HydrationRecord.VOLUME_TOTAL) { it.inLiters },
    { it.startTime to it.endTime },
    { it.volume.inLiters }
) { value, start, end ->
    HydrationRecord(start, start.offset, end, end.offset, Volume.liters(value), note())
}

private val HEART_RATE = Quantity(
    type = HeartRateRecord::class,
    isPeriod = false,
    metric = Metric(HeartRateRecord.BPM_AVG) { it.toDouble() },
    times = { it.startTime to it.endTime },
    values = { record -> record.samples.map { it.time to it.beatsPerMinute.toDouble() } },
    make = { value, start, end ->
        // A record of a series ends after it starts.
        val last = maxOf(end, start.plusMillis(1))
        val samples = listOf(HeartRateRecord.Sample(start, value.roundToLong()))
        HeartRateRecord(start, start.offset, last, last.offset, samples, note())
    },
    isSeries = true
)

private val RESTING_HEART_RATE = moment(
    RestingHeartRateRecord::class,
    Metric(RestingHeartRateRecord.BPM_AVG) { it.toDouble() },
    { it.time },
    { it.beatsPerMinute.toDouble() }
) { value, time -> RestingHeartRateRecord(time, time.offset, value.roundToLong(), note()) }

private val HEART_RATE_VARIABILITY = moment(
    HeartRateVariabilityRmssdRecord::class,
    null,
    { it.time },
    { it.heartRateVariabilityMillis }
) { value, time -> HeartRateVariabilityRmssdRecord(time, time.offset, value, note()) }

private val BLOOD_OXYGEN = moment(
    OxygenSaturationRecord::class,
    null,
    { it.time },
    { it.percentage.value }
) { value, time -> OxygenSaturationRecord(time, time.offset, Percentage(value), note()) }

private val RESPIRATORY_RATE = moment(
    RespiratoryRateRecord::class,
    null,
    { it.time },
    { it.rate }
) { value, time -> RespiratoryRateRecord(time, time.offset, value, note()) }

private val BODY_TEMPERATURE = moment(
    BodyTemperatureRecord::class,
    null,
    { it.time },
    { it.temperature.inCelsius }
) { value, time ->
    BodyTemperatureRecord(time, time.offset, note(), Temperature.celsius(value))
}

private val BLOOD_GLUCOSE = moment(
    BloodGlucoseRecord::class,
    null,
    { it.time },
    { it.level.inMillimolesPerLiter }
) { value, time ->
    BloodGlucoseRecord(time, time.offset, note(), BloodGlucose.millimolesPerLiter(value))
}

private val WEIGHT = moment(
    WeightRecord::class,
    Metric(WeightRecord.WEIGHT_AVG) { it.inKilograms },
    { it.time },
    { it.weight.inKilograms }
) { value, time -> WeightRecord(time, time.offset, Mass.kilograms(value), note()) }

private val HEIGHT = moment(
    HeightRecord::class,
    Metric(HeightRecord.HEIGHT_AVG) { it.inMeters },
    { it.time },
    { it.height.inMeters }
) { value, time -> HeightRecord(time, time.offset, Length.meters(value), note()) }

private val BODY_FAT = moment(
    BodyFatRecord::class,
    null,
    { it.time },
    { it.percentage.value }
) { value, time -> BodyFatRecord(time, time.offset, Percentage(value), note()) }

internal val HealthKind.quantity: Quantity<*>
    get() = when (this) {
        HealthKind.STEPS -> STEPS

        HealthKind.DISTANCE -> DISTANCE

        HealthKind.ACTIVE_ENERGY -> ACTIVE_ENERGY

        HealthKind.FLOORS -> FLOORS

        HealthKind.HEART_RATE -> HEART_RATE

        HealthKind.RESTING_HEART_RATE -> RESTING_HEART_RATE

        HealthKind.HEART_RATE_VARIABILITY -> HEART_RATE_VARIABILITY

        HealthKind.BLOOD_OXYGEN -> BLOOD_OXYGEN

        HealthKind.RESPIRATORY_RATE -> RESPIRATORY_RATE

        HealthKind.BODY_TEMPERATURE -> BODY_TEMPERATURE

        HealthKind.BLOOD_GLUCOSE -> BLOOD_GLUCOSE

        HealthKind.WEIGHT -> WEIGHT

        HealthKind.HEIGHT -> HEIGHT

        HealthKind.BODY_FAT -> BODY_FAT

        HealthKind.WATER -> WATER

        HealthKind.SLEEP -> throw HealthError.InvalidInput("Sleep has its own calls: `sleep` and `addSleep`.")

        HealthKind.WORKOUTS ->
            throw HealthError.InvalidInput("Workouts have their own calls: `workouts` and `addWorkout`.")
    }

internal val HealthKind.type: KClass<out Record>
    get() = when (this) {
        HealthKind.SLEEP -> SleepSessionRecord::class
        HealthKind.WORKOUTS -> ExerciseSessionRecord::class
        else -> quantity.type
    }

internal fun HealthKind.permission(access: HealthAccessKind): String = when (access) {
    HealthAccessKind.READ -> Permission.getReadPermission(type)
    HealthAccessKind.WRITE -> Permission.getWritePermission(type)
}

internal val SleepKind.stage: Int
    get() = when (this) {
        SleepKind.IN_BED -> SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED
        SleepKind.AWAKE -> SleepSessionRecord.STAGE_TYPE_AWAKE
        SleepKind.ASLEEP -> SleepSessionRecord.STAGE_TYPE_SLEEPING
        SleepKind.LIGHT -> SleepSessionRecord.STAGE_TYPE_LIGHT
        SleepKind.DEEP -> SleepSessionRecord.STAGE_TYPE_DEEP
        SleepKind.REM -> SleepSessionRecord.STAGE_TYPE_REM
    }

internal fun sleepKindOf(stage: Int): SleepKind = when (stage) {
    SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED -> SleepKind.IN_BED
    SleepSessionRecord.STAGE_TYPE_AWAKE, SleepSessionRecord.STAGE_TYPE_OUT_OF_BED -> SleepKind.AWAKE
    SleepSessionRecord.STAGE_TYPE_LIGHT -> SleepKind.LIGHT
    SleepSessionRecord.STAGE_TYPE_DEEP -> SleepKind.DEEP
    SleepSessionRecord.STAGE_TYPE_REM -> SleepKind.REM
    else -> SleepKind.ASLEEP
}

/** The first of a kind is what a new workout gets. */
private val EXERCISES = listOf(
    WorkoutKind.WALKING to ExerciseSessionRecord.EXERCISE_TYPE_WALKING,
    WorkoutKind.RUNNING to ExerciseSessionRecord.EXERCISE_TYPE_RUNNING,
    WorkoutKind.RUNNING to ExerciseSessionRecord.EXERCISE_TYPE_RUNNING_TREADMILL,
    WorkoutKind.CYCLING to ExerciseSessionRecord.EXERCISE_TYPE_BIKING,
    WorkoutKind.CYCLING to ExerciseSessionRecord.EXERCISE_TYPE_BIKING_STATIONARY,
    WorkoutKind.HIKING to ExerciseSessionRecord.EXERCISE_TYPE_HIKING,
    WorkoutKind.SWIMMING to ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_POOL,
    WorkoutKind.SWIMMING to ExerciseSessionRecord.EXERCISE_TYPE_SWIMMING_OPEN_WATER,
    WorkoutKind.ROWING to ExerciseSessionRecord.EXERCISE_TYPE_ROWING,
    WorkoutKind.ROWING to ExerciseSessionRecord.EXERCISE_TYPE_ROWING_MACHINE,
    WorkoutKind.STRENGTH to ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
    WorkoutKind.STRENGTH to ExerciseSessionRecord.EXERCISE_TYPE_WEIGHTLIFTING,
    WorkoutKind.INTERVALS to ExerciseSessionRecord.EXERCISE_TYPE_HIGH_INTENSITY_INTERVAL_TRAINING,
    WorkoutKind.YOGA to ExerciseSessionRecord.EXERCISE_TYPE_YOGA,
    WorkoutKind.PILATES to ExerciseSessionRecord.EXERCISE_TYPE_PILATES,
    WorkoutKind.DANCING to ExerciseSessionRecord.EXERCISE_TYPE_DANCING,
    WorkoutKind.CLIMBING to ExerciseSessionRecord.EXERCISE_TYPE_ROCK_CLIMBING,
    WorkoutKind.TENNIS to ExerciseSessionRecord.EXERCISE_TYPE_TENNIS,
    WorkoutKind.BADMINTON to ExerciseSessionRecord.EXERCISE_TYPE_BADMINTON,
    WorkoutKind.FOOTBALL to ExerciseSessionRecord.EXERCISE_TYPE_SOCCER,
    WorkoutKind.BASKETBALL to ExerciseSessionRecord.EXERCISE_TYPE_BASKETBALL,
    WorkoutKind.GOLF to ExerciseSessionRecord.EXERCISE_TYPE_GOLF,
    WorkoutKind.SKIING to ExerciseSessionRecord.EXERCISE_TYPE_SKIING,
    WorkoutKind.MARTIAL_ARTS to ExerciseSessionRecord.EXERCISE_TYPE_MARTIAL_ARTS,
    WorkoutKind.OTHER to ExerciseSessionRecord.EXERCISE_TYPE_OTHER_WORKOUT
)

internal val WorkoutKind.exercise: Int get() = EXERCISES.first { it.first == this }.second

internal fun workoutKindOf(exercise: Int): WorkoutKind =
    EXERCISES.firstOrNull { it.second == exercise }?.first ?: WorkoutKind.OTHER
