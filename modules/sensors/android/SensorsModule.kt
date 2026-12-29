package io.github.hyodotdev.crosstive.sensors

import android.Manifest
import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.Sensor as SystemSensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Centimeters within which something is near, as Android's own calls count it. */
private const val NEAR = 5f

private const val STEPS = Manifest.permission.ACTIVITY_RECOGNITION

/** The Kotlin implementation of the Sensors module. */
class SensorsModule : SensorsSpec {
    private val context: Context
        get() = Crosstive.applicationContext

    private val manager: SensorManager
        get() = context.getSystemService(SensorManager::class.java)

    /** Milliseconds between two readings, of each sensor the app set them for. */
    private val intervals = MutableStateFlow<Map<Sensor, Long>>(emptyMap())

    /** Whether the app may count steps, as of the last time it was checked. */
    private val countsSteps = MutableStateFlow(false)

    /** Where readings arrive, away from the main thread. It sleeps while nothing listens. */
    private val handler by lazy { Handler(HandlerThread("crosstive.sensors").apply { start() }.looper) }

    override suspend fun isAvailable(sensor: Sensor): Boolean = when (sensor) {
        // Android may hide the counter itself from an app without the permission.
        Sensor.STEP_COUNTER ->
            find(sensor) != null ||
                context.packageManager.hasSystemFeature(PackageManager.FEATURE_SENSOR_STEP_COUNTER)

        else -> find(sensor) != null
    }

    override suspend fun requestPermission(sensor: Sensor): SensorPermission {
        if (!isAvailable(sensor)) throw SensorsError.Unavailable()
        if (sensor != Sensor.STEP_COUNTER) return SensorPermission.GRANTED
        if (!mayCountSteps()) {
            if (!Crosstive.canAskPermissions) throw SensorsError.Busy()
            Crosstive.requestPermissions(STEPS)
        }
        // Starts the listeners that came before the user allowed it.
        countsSteps.value = mayCountSteps()
        return permission(sensor)
    }

    override suspend fun permission(sensor: Sensor): SensorPermission {
        if (!isAvailable(sensor)) throw SensorsError.Unavailable()
        if (sensor != Sensor.STEP_COUNTER || mayCountSteps()) return SensorPermission.GRANTED
        val access = Crosstive.permissionAccess(STEPS)
        return if (access == PermissionAccess.DENIED) SensorPermission.DENIED else SensorPermission.NOT_ASKED
    }

    override fun setInterval(sensor: Sensor, intervalMs: UInt) {
        if (intervalMs < 10u) throw SensorsError.InvalidInput("An interval is 10 milliseconds or more.")
        intervals.update { it + (sensor to intervalMs.toLong()) }
    }

    override fun accelerationChanged(): Flow<Reading> = readings(Sensor.ACCELEROMETER, ::pull)

    override fun linearAccelerationChanged(): Flow<Reading> = readings(Sensor.LINEAR_ACCELERATION, ::pull)

    override fun rotationChanged(): Flow<Reading> = readings(Sensor.GYROSCOPE, ::axes)

    override fun magneticFieldChanged(): Flow<Reading> = readings(Sensor.MAGNETOMETER, ::axes)

    override fun attitudeChanged(): Flow<Attitude> = readings(Sensor.ATTITUDE) {
        val quaternion = FloatArray(4)
        SensorManager.getQuaternionFromVector(quaternion, it.values)
        val (w, x, y, z) = quaternion.map(Float::toDouble)
        attitude(w, x, y, z, it.epochMilliseconds())
    }

    override fun lightChangedAndroid(): Flow<Light> = readings(Sensor.LIGHT) {
        Light(lux = it.values[0].toDouble(), at = it.epochMilliseconds())
    }

    override fun proximityChanged(): Flow<Proximity> {
        val source = find(Sensor.PROXIMITY) ?: return emptyFlow()
        // Most sensors know only `0` and their range.
        val reach = source.maximumRange.coerceAtMost(NEAR)
        return events(source, SensorManager.SENSOR_DELAY_NORMAL)
            .map { it < reach }
            .distinctUntilChanged()
            .map { Proximity(near = it, at = System.currentTimeMillis().toDouble()) }
    }

    override fun pressureChanged(): Flow<Pressure> = flow {
        var start: Float? = null
        val pressures = readings(Sensor.BAROMETER) {
            val altitude = SensorManager.getAltitude(SensorManager.PRESSURE_STANDARD_ATMOSPHERE, it.values[0])
            val from = start ?: altitude.also { first -> start = first }
            Pressure(
                hectopascals = it.values[0].toDouble(),
                relativeAltitude = (altitude - from).toDouble(),
                at = it.epochMilliseconds()
            )
        }
        emitAll(pressures)
    }

    override fun stepped(): Flow<Steps> = flow {
        awaitPermission()
        val counter = find(Sensor.STEP_COUNTER) ?: return@flow
        var start: Float? = null
        var last = 0u
        events(counter, SensorManager.SENSOR_DELAY_NORMAL).collect {
            // The counter runs since the device started, and first tells where it is.
            val from = start ?: it.also { first -> start = first }
            val count = (it - from).toUInt()
            if (count > last) {
                last = count
                emit(Steps(count))
            }
        }
    }

    /** The runtime ends the events; the next JavaScript starts with the intervals nobody set. */
    override fun javaScriptStopped() {
        intervals.value = emptyMap()
    }

    /** Waits until the user allows counting steps, in the question or in the settings. */
    private suspend fun awaitPermission() {
        val application = context as Application
        val returning = object : Application.ActivityLifecycleCallbacks {
            override fun onActivityResumed(activity: Activity) {
                countsSteps.value = mayCountSteps()
            }

            override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit

            override fun onActivityStarted(activity: Activity) = Unit

            override fun onActivityPaused(activity: Activity) = Unit

            override fun onActivityStopped(activity: Activity) = Unit

            override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit

            override fun onActivityDestroyed(activity: Activity) = Unit
        }
        application.registerActivityLifecycleCallbacks(returning)
        try {
            countsSteps.value = mayCountSteps()
            countsSteps.first { it }
        } finally {
            application.unregisterActivityLifecycleCallbacks(returning)
        }
    }

    /** Below Android 10 the step counter needs no permission. */
    private fun mayCountSteps(): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
        context.checkSelfPermission(STEPS) == PackageManager.PERMISSION_GRANTED

    private fun find(sensor: Sensor): SystemSensor? {
        val manager = manager
        return types(sensor).firstNotNullOfOrNull { manager.getDefaultSensor(it) }
    }

    /** The system's sensors that can stand for [sensor], best first. */
    private fun types(sensor: Sensor): List<Int> = when (sensor) {
        Sensor.ACCELEROMETER -> listOf(SystemSensor.TYPE_ACCELEROMETER)

        Sensor.LINEAR_ACCELERATION -> listOf(SystemSensor.TYPE_LINEAR_ACCELERATION)

        Sensor.GYROSCOPE -> listOf(SystemSensor.TYPE_GYROSCOPE)

        Sensor.MAGNETOMETER -> listOf(SystemSensor.TYPE_MAGNETIC_FIELD)

        // The first leaves the compass out, so a magnet nearby does not turn `yaw`; the last does
        // without a gyroscope.
        Sensor.ATTITUDE -> listOf(
            SystemSensor.TYPE_GAME_ROTATION_VECTOR,
            SystemSensor.TYPE_ROTATION_VECTOR,
            SystemSensor.TYPE_GEOMAGNETIC_ROTATION_VECTOR
        )

        Sensor.BAROMETER -> listOf(SystemSensor.TYPE_PRESSURE)

        Sensor.STEP_COUNTER -> listOf(SystemSensor.TYPE_STEP_COUNTER)

        Sensor.LIGHT -> listOf(SystemSensor.TYPE_LIGHT)

        Sensor.PROXIMITY -> listOf(SystemSensor.TYPE_PROXIMITY)
    }

    /** What [read] makes of the sensor's events, at the interval the app set, also when it changes. */
    private fun <T> readings(sensor: Sensor, read: (SensorEvent) -> T): Flow<T> = callbackFlow {
        val source = find(sensor)
        if (source != null) {
            // Written on the sensor thread and in the collector below, one after the other.
            var last = Long.MIN_VALUE

            fun listener(interval: Long) = sensorListener { event ->
                // The rate is a hint, so a reading that comes early is left out, with a tenth for jitter.
                if (last == Long.MIN_VALUE || event.timestamp - last >= interval * 900_000) {
                    last = event.timestamp
                    trySend(read(event))
                }
            }
            launch {
                var current: SensorEventListener? = null
                try {
                    intervals.map { it[sensor] ?: 100L }.distinctUntilChanged().collect { interval ->
                        val next = listener(interval)
                        val microseconds = (interval * 1000).coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
                        // The new one starts first: a sensor that stops in between forgets its `yaw`.
                        manager.registerListener(next, source, microseconds, handler)
                        current?.let(manager::unregisterListener)
                        current = next
                    }
                } finally {
                    current?.let(manager::unregisterListener)
                }
            }
        }
        awaitClose()
    }.conflate()

    /** The first value of each event. */
    private fun events(source: SystemSensor, delay: Int): Flow<Float> = callbackFlow {
        val listener = sensorListener { trySend(it.values[0]) }
        manager.registerListener(listener, source, delay, handler)
        awaitClose { manager.unregisterListener(listener) }
    }
}

private fun pull(event: SensorEvent): Reading =
    acceleration(event.values[0], event.values[1], event.values[2], event.epochMilliseconds())

private fun axes(event: SensorEvent): Reading = Reading(
    x = event.values[0].toDouble(),
    y = event.values[1].toDouble(),
    z = event.values[2].toDouble(),
    at = event.epochMilliseconds()
)

/** When it was read, in milliseconds since 1970. Its own time counts from the device's start. */
private fun SensorEvent.epochMilliseconds(): Double {
    val age = (SystemClock.elapsedRealtimeNanos() - timestamp) / 1e6
    // Some devices count from another moment; the event has only just arrived then.
    return System.currentTimeMillis() - (age.takeIf { it in 0.0..60_000.0 } ?: 0.0)
}

private fun sensorListener(receive: (SensorEvent) -> Unit) = object : SensorEventListener {
    override fun onSensorChanged(event: SensorEvent) = receive(event)

    override fun onAccuracyChanged(sensor: SystemSensor, accuracy: Int) = Unit
}
