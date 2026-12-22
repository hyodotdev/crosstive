package io.github.hyodotdev.crosstive.location

import android.content.Context
import android.hardware.GeomagneticField
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.hardware.display.DisplayManager
import android.location.Location
import android.view.Display
import android.view.Surface
import kotlin.math.abs
import kotlin.math.min
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.conflate

/**
 * Where the top of the screen points, while someone collects. [position] gives the local difference
 * between the poles.
 */
internal fun headings(context: Context, position: () -> Location?): Flow<Heading> = callbackFlow {
    val sensors = context.getSystemService(SensorManager::class.java)
    val source = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
    val display = context.getSystemService(DisplayManager::class.java).getDisplay(Display.DEFAULT_DISPLAY)
    val declination = position()?.run {
        GeomagneticField(latitude.toFloat(), longitude.toFloat(), altitude.toFloat(), time).declination
    }
    val listener = object : SensorEventListener {
        private val rotation = FloatArray(9)
        private val turned = FloatArray(9)
        private val angles = FloatArray(3)
        private var last = Double.NaN

        override fun onSensorChanged(event: SensorEvent) {
            SensorManager.getRotationMatrixFromVector(rotation, event.values)
            val (x, y) = when (display.rotation) {
                Surface.ROTATION_90 -> SensorManager.AXIS_Y to SensorManager.AXIS_MINUS_X
                Surface.ROTATION_180 -> SensorManager.AXIS_MINUS_X to SensorManager.AXIS_MINUS_Y
                Surface.ROTATION_270 -> SensorManager.AXIS_MINUS_Y to SensorManager.AXIS_X
                else -> SensorManager.AXIS_X to SensorManager.AXIS_Y
            }
            SensorManager.remapCoordinateSystem(rotation, x, y, turned)
            SensorManager.getOrientation(turned, angles)
            val magnetic = degrees(angles[0])
            // As iOS, which reports a turn of one degree.
            val change = abs(magnetic - last)
            if (min(change, 360 - change) < 1) return
            last = magnetic
            val accuracy = event.values.getOrNull(4)?.takeIf { it >= 0 }?.let {
                Math.toDegrees(it.toDouble())
            }
            trySend(Heading(magnetic, declination?.let { (magnetic + it + 360) % 360 }, accuracy))
        }

        override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit
    }
    if (source != null) sensors.registerListener(listener, source, SensorManager.SENSOR_DELAY_UI)
    awaitClose { sensors.unregisterListener(listener) }
}.conflate()

private fun degrees(radians: Float): Double = (Math.toDegrees(radians.toDouble()) + 360) % 360
