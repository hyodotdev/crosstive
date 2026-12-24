package io.github.hyodotdev.crosstive.location

import android.content.Context
import android.hardware.GeomagneticField
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.location.Location
import kotlin.math.abs
import kotlin.math.min
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.conflate

/**
 * Where the top of the device points, while someone collects, also when the screen turned, as on iOS.
 * [position] gives the local difference between the poles.
 */
internal fun headings(context: Context, position: () -> Location?): Flow<Heading> = callbackFlow {
    val sensors = context.getSystemService(SensorManager::class.java)
    val source = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
    val listener = object : SensorEventListener {
        private val rotation = FloatArray(9)
        private val angles = FloatArray(3)
        private var last = Double.NaN
        private var declination: Float? = null

        override fun onSensorChanged(event: SensorEvent) {
            SensorManager.getRotationMatrixFromVector(rotation, event.values)
            SensorManager.getOrientation(rotation, angles)
            val magnetic = degrees(angles[0])
            // As iOS, which reports a turn of one degree.
            val change = abs(magnetic - last)
            if (min(change, 360 - change) < 1) return
            last = magnetic
            // The position can become known only later.
            val difference = declination ?: position()?.declination()?.also { declination = it }
            val accuracy = event.values.getOrNull(4)?.takeIf { it >= 0 }?.let {
                Math.toDegrees(it.toDouble())
            }
            trySend(Heading(magnetic, difference?.let { (magnetic + it + 360) % 360 }, accuracy))
        }

        override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit
    }
    if (source != null) sensors.registerListener(listener, source, SensorManager.SENSOR_DELAY_UI)
    awaitClose { sensors.unregisterListener(listener) }
}.conflate()

private fun Location.declination(): Float =
    GeomagneticField(latitude.toFloat(), longitude.toFloat(), altitude.toFloat(), time).declination

private fun degrees(radians: Float): Double = (Math.toDegrees(radians.toDouble()) + 360) % 360
