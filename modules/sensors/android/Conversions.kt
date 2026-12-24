package io.github.hyodotdev.crosstive.sensors

import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.atan2

/** Meters per second squared in one unit of gravity, the one Core Motion uses. */
private const val GRAVITY = 9.80665

/** Beyond this sine of the pitch, turning around `y` and around the ground's axis look the same. */
private const val UPRIGHT = 0.999999

/**
 * Android's accelerometer reports the push that holds the device, in m/s²: flat on a table it
 * reads `z` = `+9.8`. The spec has gravity's pull, in units of gravity: `z` = `-1`. Without
 * gravity the sign and the unit differ the same way.
 */
internal fun acceleration(x: Float, y: Float, z: Float, at: Double): Reading =
    Reading(x = -x / GRAVITY, y = -y / GRAVITY, z = -z / GRAVITY, at = at)

/**
 * The angles of the unit quaternion that turns the device's axes into the ground's, whose `z`
 * points up. The turn is `yaw` around `z`, then `pitch` around the new `x`, then `roll` around
 * the new `y`, as in Core Motion.
 */
internal fun attitude(w: Double, x: Double, y: Double, z: Double, at: Double): Attitude {
    // Entries of the rotation matrix, by row and column.
    val m32 = 2 * (y * z + w * x)
    if (abs(m32) > UPRIGHT) {
        val m11 = 1 - 2 * (y * y + z * z)
        val m21 = 2 * (x * y + w * z)
        // The whole turn goes to `yaw`.
        return Attitude(pitch = asin(m32.coerceIn(-1.0, 1.0)), roll = 0.0, yaw = atan2(m21, m11), at = at)
    }
    val m12 = 2 * (x * y - w * z)
    val m22 = 1 - 2 * (x * x + z * z)
    val m31 = 2 * (x * z - w * y)
    val m33 = 1 - 2 * (x * x + y * y)
    return Attitude(pitch = asin(m32), roll = atan2(-m31, m33), yaw = atan2(-m12, m22), at = at)
}
