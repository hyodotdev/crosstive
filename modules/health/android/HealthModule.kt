package io.github.hyodotdev.crosstive.health

import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.RemoteException
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission as Permission
import androidx.health.connect.client.records.ActiveCaloriesBurnedRecord
import androidx.health.connect.client.records.DistanceRecord
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.metadata.Metadata
import androidx.health.connect.client.request.AggregateGroupByDurationRequest
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.request.AggregateRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import androidx.health.connect.client.units.Energy
import androidx.health.connect.client.units.Length
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.github.hyodotdev.crosstive.Crosstive
import java.io.IOException
import java.time.Duration
import java.time.Instant
import java.time.LocalDateTime
import java.time.Period
import java.time.ZoneId
import java.time.ZoneOffset
import java.time.temporal.ChronoUnit
import java.util.UUID
import kotlin.reflect.KClass
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Widen what the app reads, on a phone whose Health Connect has them. */
private val WIDER_READING = mapOf(
    Permission.PERMISSION_READ_HEALTH_DATA_HISTORY to HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_HISTORY,
    Permission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND to
        HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND
)

private const val STORE = "com.google.android.apps.healthdata"

/** How long before a time to look for a night or a series of heart rates that reaches into it. */
private val LONGEST_RECORD = Duration.ofDays(1)

/** The Kotlin implementation of the Health module. */
class HealthModule : HealthSpec {
    private val context get() = Crosstive.applicationContext

    /** Held while the system asks the user. */
    private val question = Mutex()

    private val status
        get() = if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            HealthConnectClient.SDK_UNAVAILABLE
        } else {
            HealthConnectClient.getSdkStatus(context)
        }

    override suspend fun state(): HealthState = when (status) {
        HealthConnectClient.SDK_AVAILABLE -> HealthState.AVAILABLE
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED -> HealthState.NEEDS_INSTALL
        else -> HealthState.UNAVAILABLE
    }

    override fun openSettingsAndroid() {
        val intent = when (status) {
            HealthConnectClient.SDK_AVAILABLE -> HealthConnectClient.getHealthConnectManageDataIntent(context)

            HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED ->
                Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$STORE"))

            else -> throw HealthError.Unsupported()
        }
        try {
            context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (error: ActivityNotFoundException) {
            throw HealthError.Unsupported()
        }
    }

    // Permissions.

    override suspend fun requestPermission(access: HealthAccess) = asking { client ->
        val wanted = access.read.orEmpty().map { it.permission(HealthAccessKind.READ) }.toSet() +
            access.write.orEmpty().map { it.permission(HealthAccessKind.WRITE) }
        val declared = declaredPermissions()
        val undeclared = wanted - declared
        // Android asks for nothing, and says nothing, for a permission that the app does not declare.
        if (undeclared.isNotEmpty()) {
            throw HealthError.NotConfigured(
                "Add to android.permissions: ${undeclared.sorted().joinToString()}"
            )
        }
        val wider = WIDER_READING.filterKeys { it in declared && access.read.orEmpty().isNotEmpty() }
            .filterValues {
                client.features.getFeatureStatus(it) == HealthConnectFeatures.FEATURE_STATUS_AVAILABLE
            }
        val missing = wanted + wider.keys - client.permissionController.getGrantedPermissions()
        if (missing.isNotEmpty()) question.withLock { ask(missing) }
    }

    private fun declaredPermissions(): Set<String> {
        val flags = PackageManager.GET_PERMISSIONS

        @Suppress("DEPRECATION")
        return context.packageManager.getPackageInfo(context.packageName, flags)
            .requestedPermissions.orEmpty().toSet()
    }

    private suspend fun ask(permissions: Set<String>) = withContext(Dispatchers.Main) {
        val activity = Crosstive.currentActivity as? ComponentActivity
            ?: throw HealthError.Failed("The app is not on the screen.")
        suspendCancellableCoroutine { answer ->
            lateinit var launcher: ActivityResultLauncher<Set<String>>
            lateinit var destroyed: LifecycleEventObserver

            fun close() {
                launcher.unregister()
                activity.lifecycle.removeObserver(destroyed)
            }

            fun finish() {
                close()
                if (answer.isActive) answer.resumeWith(Result.success(Unit))
            }
            launcher = activity.activityResultRegistry.register(
                "crosstive-health-${UUID.randomUUID()}",
                PermissionController.createRequestPermissionResultContract()
            ) { finish() }
            // A recreated activity never receives the result, and the call would wait forever.
            destroyed = LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_DESTROY) finish()
            }
            activity.lifecycle.addObserver(destroyed)
            answer.invokeOnCancellation { activity.runOnUiThread(::close) }
            launcher.launch(permissions)
        }
    }

    override suspend fun permission(kind: HealthKind, access: HealthAccessKind): HealthPermission =
        asking { client ->
            val isGranted = kind.permission(access) in client.permissionController.getGrantedPermissions()
            if (isGranted) HealthPermission.GRANTED else HealthPermission.DENIED
        }

    // Numbers.

    override suspend fun total(kind: HealthKind, range: HealthRange): Double? = asking { client ->
        val quantity = kind.quantity
        if (range.isEmpty) return@asking null
        val metric = quantity.metric
        if (metric == null) {
            quantity.average(client.all(quantity.type, range.filter))
        } else {
            client.aggregate(AggregateRequest(setOf(metric.metric), range.filter)).let(metric.value)
        }
    }

    override suspend fun totals(
        kind: HealthKind,
        range: HealthRange,
        every: HealthPeriod
    ): List<HealthTotal> = asking { client ->
        val (from, to) = range.from to range.to
        if (from >= to) return@asking emptyList()
        val parts = every.parts(from, to)
        val quantity = kind.quantity
        val metric = quantity.metric
        val values = if (metric == null) {
            val records = client.all(quantity.type, TimeRangeFilter.between(from, to))
            parts.associate { (start, end) ->
                val inside = records.filter { quantity.time(it) >= start && quantity.time(it) < end }
                start to quantity.average(inside)
            }
        } else {
            // Health Connect cuts a time only into equal parts, which months and the first part are not.
            val (single, equal) = parts.partition { (start) -> every == HealthPeriod.MONTH || start < from }
            val singles = single.associate { (start, end) ->
                val time = TimeRangeFilter.between(maxOf(start, from), minOf(end, to))
                start to metric.value(client.aggregate(AggregateRequest(setOf(metric.metric), time)))
            }
            singles + equal.firstOrNull()?.let { client.totals(metric, it.first, to, every) }.orEmpty()
        }
        parts.map { (start, end) ->
            HealthTotal(
                start = maxOf(start, from).milliseconds,
                end = minOf(end, to).milliseconds,
                value = values[start]
            )
        }
    }

    /** The totals of equal parts, by the start of each. */
    private suspend fun HealthConnectClient.totals(
        metric: Metric<*>,
        from: Instant,
        to: Instant,
        every: HealthPeriod
    ): Map<Instant, Double?> = if (every == HealthPeriod.HOUR) {
        val time = TimeRangeFilter.between(from, to)
        aggregateGroupByDuration(
            AggregateGroupByDurationRequest(setOf(metric.metric), time, Duration.ofHours(1))
        ).associate { it.startTime to metric.value(it.result) }
    } else {
        val time = TimeRangeFilter.between(from.local, to.local)
        val length = if (every == HealthPeriod.WEEK) Period.ofWeeks(1) else Period.ofDays(1)
        aggregateGroupByPeriod(AggregateGroupByPeriodRequest(setOf(metric.metric), time, length))
            .associate { it.startTime.atZone(ZoneId.systemDefault()).toInstant() to metric.value(it.result) }
    }

    override suspend fun samples(kind: HealthKind, range: HealthRange, limit: UInt?): List<HealthSample> =
        asking { client ->
            val quantity = kind.quantity
            if (range.isEmpty || limit == 0u) return@asking emptyList()
            val most = limit?.coerceAtMost(Int.MAX_VALUE.toUInt())?.toInt() ?: Int.MAX_VALUE
            val longest = if (quantity.isSeries) LONGEST_RECORD else Duration.ZERO
            val size = if (quantity.isSeries) PAGE else minOf(PAGE, most)
            val starts = range.starts
            var newest = emptyList<HealthSample>()
            client.read(quantity.type, range.filterFrom(longest), size) { records ->
                newest = (newest + records.flatMap(quantity::samples).filter { it.start in starts })
                    .sortedByDescending { it.start }
                    .take(most)
                // The records of later pages start earlier, but a series may still hold newer measurements.
                val next = records.lastOrNull()?.let { quantity.time(it) + longest }
                newest.size == most && next != null && next.milliseconds <= newest.last().start
            }
            newest
        }

    override suspend fun add(kind: HealthKind, samples: List<NewHealthSample>): List<String> =
        asking { client ->
            val quantity = kind.quantity
            val records = samples.map { sample ->
                val start = sample.start.instant
                val end = sample.end?.instant ?: start
                requireOrder(start, end, isPeriod = quantity.isPeriod)
                quantity.record(sample.value, start, end)
            }
            if (records.isEmpty()) emptyList() else client.insertRecords(records).recordIdsList
        }

    override suspend fun remove(kind: HealthKind, ids: List<String>) = asking { client ->
        if (ids.isEmpty()) return@asking
        client.deleteRecords(kind.type, ids, emptyList())
        if (kind != HealthKind.WORKOUTS) return@asking
        val allowed = client.permissionController.getGrantedPermissions()
        for (type in listOf(DistanceRecord::class, ActiveCaloriesBurnedRecord::class)) {
            if (Permission.getWritePermission(type) !in allowed) continue
            client.deleteRecords(type, emptyList(), ids.map { partOf(it) })
        }
    }

    /** The app's own ID of what [addWorkout] adds beside the workout with this [id]. */
    private fun partOf(id: String) = "crosstive.workout.$id"

    private fun requireOrder(start: Instant, end: Instant, isPeriod: Boolean) {
        if (end < start) throw HealthError.Failed("The end is before the start.")
        if (isPeriod && end == start) throw HealthError.Failed("Android needs an end after the start.")
    }

    // Sleep.

    override suspend fun sleep(range: HealthRange): List<SleepStage> = asking { client ->
        if (range.isEmpty) return@asking emptyList()
        val starts = range.starts
        client.all(SleepSessionRecord::class, range.filterFrom(LONGEST_RECORD)).flatMap { night ->
            val source = night.metadata.dataOrigin.packageName
            val stages = night.stages.map {
                SleepStage(sleepKindOf(it.stage), it.startTime.milliseconds, it.endTime.milliseconds, source)
            }
            stages.ifEmpty {
                listOf(
                    SleepStage(
                        SleepKind.ASLEEP,
                        night.startTime.milliseconds,
                        night.endTime.milliseconds,
                        source
                    )
                )
            }
        }.filter { it.start in starts }.sortedBy { it.start }
    }

    override suspend fun addSleep(stages: List<NewSleepStage>) = asking { client ->
        if (stages.isEmpty()) return@asking
        val parts = stages.sortedBy { it.start }.map {
            val (start, end) = it.start.instant to it.end.instant
            requireOrder(start, end, isPeriod = true)
            SleepSessionRecord.Stage(start, end, it.kind.stage)
        }
        val (start, end) = parts.first().startTime to parts.maxOf { it.endTime }
        // Health Connect takes no stages that overlap, so the time in bed fills what the others leave free.
        val (inBed, others) = parts.partition { it.stage == SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED }
        val apart = inBed.fold(others) { taken, stage ->
            (taken + stage.around(taken)).sortedBy { it.startTime }
        }
        client.insertRecords(
            listOf(
                SleepSessionRecord(
                    startTime = start,
                    startZoneOffset = start.offset,
                    endTime = end,
                    endZoneOffset = end.offset,
                    metadata = Metadata.unknownRecordingMethod(),
                    stages = apart
                )
            )
        )
    }

    /** The parts of a stage that [others], sorted by their start, leave free. */
    private fun SleepSessionRecord.Stage.around(
        others: List<SleepSessionRecord.Stage>
    ): List<SleepSessionRecord.Stage> =
        (listOf(startTime) + others.map { it.endTime }).zip(others.map { it.startTime } + endTime)
            .map { (from, to) -> maxOf(from, startTime) to minOf(to, endTime) }
            .filter { (from, to) -> from < to }
            .map { (from, to) -> SleepSessionRecord.Stage(from, to, stage) }

    // Workouts.

    override suspend fun workouts(range: HealthRange): List<Workout> = asking { client ->
        if (range.isEmpty) return@asking emptyList()
        val allowed = client.permissionController.getGrantedPermissions()
        val metrics = setOfNotNull(
            DistanceRecord.DISTANCE_TOTAL.takeIf {
                Permission.getReadPermission(DistanceRecord::class) in allowed
            },
            ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL.takeIf {
                Permission.getReadPermission(ActiveCaloriesBurnedRecord::class) in allowed
            }
        )
        client.all(ExerciseSessionRecord::class, range.filter).map { workout ->
            val totals = metrics.takeIf { it.isNotEmpty() }?.let {
                val during = TimeRangeFilter.between(workout.startTime, workout.endTime)
                client.aggregate(AggregateRequest(it, during, setOf(workout.metadata.dataOrigin)))
            }
            Workout(
                id = workout.metadata.id,
                kind = workoutKindOf(workout.exerciseType),
                start = workout.startTime.milliseconds,
                end = workout.endTime.milliseconds,
                distance = totals?.get(DistanceRecord.DISTANCE_TOTAL)?.inMeters,
                energy = totals?.get(ActiveCaloriesBurnedRecord.ACTIVE_CALORIES_TOTAL)?.inKilocalories,
                source = workout.metadata.dataOrigin.packageName
            )
        }
    }

    override suspend fun addWorkout(workout: NewWorkout): String = asking { client ->
        val (start, end) = workout.start.instant to workout.end.instant
        requireOrder(start, end, isPeriod = true)
        val session = ExerciseSessionRecord(
            startTime = start,
            startZoneOffset = start.offset,
            endTime = end,
            endZoneOffset = end.offset,
            metadata = Metadata.unknownRecordingMethod(),
            exerciseType = workout.kind.exercise
        )
        val id = client.insertRecords(listOf(session)).recordIdsList.first()
        val note = Metadata.unknownRecordingMethod(clientRecordId = partOf(id))
        val parts = listOfNotNull<Record>(
            workout.distance?.let {
                DistanceRecord(start, start.offset, end, end.offset, Length.meters(it), note)
            },
            workout.energy?.let {
                ActiveCaloriesBurnedRecord(
                    start,
                    start.offset,
                    end,
                    end.offset,
                    Energy.kilocalories(it),
                    note
                )
            }
        )
        try {
            if (parts.isNotEmpty()) client.insertRecords(parts)
        } catch (error: Exception) {
            client.deleteRecords(ExerciseSessionRecord::class, listOf(id), emptyList())
            throw error
        }
        id
    }

    // Asking Health Connect.

    /** Every record in a time, the newest first. */
    private suspend fun <T : Record> HealthConnectClient.all(
        type: KClass<T>,
        filter: TimeRangeFilter
    ): List<T> {
        val all = mutableListOf<T>()
        read(type, filter, PAGE) { records ->
            all += records
            false
        }
        return all
    }

    /** Reads the records in a time page by page, the newest first, until one [isEnough]. */
    private suspend fun <T : Record> HealthConnectClient.read(
        type: KClass<T>,
        filter: TimeRangeFilter,
        size: Int,
        isEnough: (List<T>) -> Boolean
    ) {
        var page: String? = null
        do {
            val answer = readRecords(
                ReadRecordsRequest(type, filter, ascendingOrder = false, pageSize = size, pageToken = page)
            )
            page = answer.pageToken
        } while (!isEnough(answer.records) && page != null)
    }

    private suspend fun <T> asking(work: suspend (HealthConnectClient) -> T): T {
        if (status != HealthConnectClient.SDK_AVAILABLE) throw HealthError.Unsupported()
        try {
            return work(HealthConnectClient.getOrCreate(context))
        } catch (error: CancellationException) {
            throw error
        } catch (error: HealthError) {
            throw error
        } catch (_: SecurityException) {
            throw HealthError.PermissionDenied()
        } catch (error: RemoteException) {
            throw HealthError.Failed(error.message ?: "Health Connect did not answer.")
        } catch (error: IOException) {
            throw HealthError.Failed(error.message ?: "Health Connect could not read its data.")
        } catch (error: IllegalArgumentException) {
            throw HealthError.Failed(error.message ?: "Health Connect refused a value.")
        } catch (error: IllegalStateException) {
            throw HealthError.Failed(error.message ?: "Health Connect is not ready.")
        }
    }

    private companion object {
        const val PAGE = 1000
    }
}

internal val Double.instant: Instant get() = Instant.ofEpochMilli(toLong())
internal val Instant.milliseconds: Double get() = toEpochMilli().toDouble()
internal val Instant.offset: ZoneOffset get() = ZoneId.systemDefault().rules.getOffset(this)
private val Instant.local: LocalDateTime get() = LocalDateTime.ofInstant(this, ZoneId.systemDefault())

private val HealthRange.from get() = start.instant
private val HealthRange.to get() = end?.instant ?: Instant.now()

/** Health Connect refuses a time without a length. */
private val HealthRange.isEmpty get() = from >= to
private val HealthRange.filter get() = TimeRangeFilter.between(from, to)

/** Also finds what starts up to [earlier] before the time, but not before 1970. */
private fun HealthRange.filterFrom(earlier: Duration) =
    TimeRangeFilter.between(minOf(from, maxOf(from - earlier, Instant.EPOCH)), to)

/** What starts here counts, as on iOS. */
private val HealthRange.starts get() = from.milliseconds..<to.milliseconds

/** The parts from the start of the first hour or day to [to], in the user's calendar. */
private fun HealthPeriod.parts(from: Instant, to: Instant): List<Pair<Instant, Instant>> {
    val zoned = from.atZone(ZoneId.systemDefault())
    val first = zoned.truncatedTo(if (this == HealthPeriod.HOUR) ChronoUnit.HOURS else ChronoUnit.DAYS)

    /** Counted from the first, so the months of the 31st do not wander. */
    fun at(index: Long) = when (this) {
        HealthPeriod.HOUR -> first.plusHours(index)
        HealthPeriod.DAY -> first.plusDays(index)
        HealthPeriod.WEEK -> first.plusWeeks(index)
        HealthPeriod.MONTH -> first.plusMonths(index)
    }.toInstant()
    return generateSequence(0L) { it + 1 }
        .map { at(it) to at(it + 1) }
        .takeWhile { (start) -> start < to }
        .toList()
}
