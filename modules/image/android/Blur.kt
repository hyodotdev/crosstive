package io.github.hyodotdev.crosstive.images

import android.graphics.Bitmap
import kotlin.math.max
import kotlin.math.roundToInt

/** Blurs a picture below Android 12, where views have no blur effect. */
internal object Blur {
    /**
     * A copy of `bitmap` blurred by `radius` of its pixels. It blurs a smaller copy three times
     * with a box, which comes close to a Gaussian blur at a fraction of the work.
     */
    fun blurred(bitmap: Bitmap, radius: Float): Bitmap {
        val shrink = max(1f, radius / 4)
        val width = max(1, (bitmap.width / shrink).roundToInt())
        val height = max(1, (bitmap.height / shrink).roundToInt())
        // A copy first, since a hardware bitmap cannot be read or drawn in software.
        val copy = bitmap.copy(Bitmap.Config.ARGB_8888, false)
        val small = Bitmap.createScaledBitmap(copy, width, height, true)
        val box = max(1, (radius / shrink / 2).roundToInt())
        val pixels = IntArray(width * height)
        small.getPixels(pixels, 0, width, 0, 0, width, height)
        val spare = IntArray(pixels.size)
        repeat(3) {
            pass(pixels, spare, width, height, box, 1, width)
            pass(spare, pixels, height, width, box, width, 1)
        }
        return Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888)
    }

    /** Averages each line of `count` pixels over `2 * box + 1` neighbors, edges repeated. */
    private fun pass(
        from: IntArray,
        to: IntArray,
        count: Int,
        lines: Int,
        box: Int,
        step: Int,
        lineStep: Int
    ) {
        val span = 2 * box + 1
        for (line in 0 until lines) {
            val start = line * lineStep
            var alpha = 0
            var red = 0
            var green = 0
            var blue = 0
            for (offset in -box..box) {
                val pixel = from[start + offset.coerceIn(0, count - 1) * step]
                alpha += pixel ushr 24
                red += pixel shr 16 and 255
                green += pixel shr 8 and 255
                blue += pixel and 255
            }
            for (index in 0 until count) {
                to[start + index * step] =
                    (alpha / span shl 24) or (red / span shl 16) or (green / span shl 8) or (blue / span)
                val leaving = from[start + (index - box).coerceIn(0, count - 1) * step]
                val entering = from[start + (index + box + 1).coerceIn(0, count - 1) * step]
                alpha += (entering ushr 24) - (leaving ushr 24)
                red += (entering shr 16 and 255) - (leaving shr 16 and 255)
                green += (entering shr 8 and 255) - (leaving shr 8 and 255)
                blue += (entering and 255) - (leaving and 255)
            }
        }
    }
}
