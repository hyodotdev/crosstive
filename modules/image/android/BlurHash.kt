package io.github.hyodotdev.crosstive.images

import android.graphics.Bitmap
import android.util.LruCache
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.pow

/** Turns a BlurHash into a small picture, as the format at blurha.sh describes it. */
internal object BlurHash {
    private const val DIGITS =
        "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~"

    // Keeps about 2 MB of decoded placeholders.
    private val cache =
        object : LruCache<String, Bitmap>(2 * 1024 * 1024) {
            override fun sizeOf(key: String, value: Bitmap) = value.allocationByteCount
        }

    /** The picture `hash` describes, `width` by `height` pixels, or `null` when it is malformed. */
    fun bitmap(hash: String, width: Int, height: Int): Bitmap? {
        val key = "$hash|$width|$height"
        cache.get(key)?.let { return it }
        val pixels = decode(hash, width, height) ?: return null
        val bitmap = Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888)
        cache.put(key, bitmap)
        return bitmap
    }

    fun clear() = cache.evictAll()

    /** Opaque ARGB pixels, row by row. */
    private fun decode(hash: String, width: Int, height: Int): IntArray? {
        if (hash.length < 6 || width <= 0 || height <= 0) return null
        val size = number(hash, 0, 1) ?: return null
        val quantized = number(hash, 1, 2) ?: return null
        val columns = size % 9 + 1
        val rows = size / 9 + 1
        if (hash.length != 4 + 2 * columns * rows) return null
        val dc = number(hash, 2, 6) ?: return null
        val maximum = (quantized + 1) / 166.0
        val colors = DoubleArray(columns * rows * 3)
        colors[0] = linear(dc shr 16)
        colors[1] = linear(dc shr 8 and 255)
        colors[2] = linear(dc and 255)
        for (index in 1 until columns * rows) {
            val ac = number(hash, 4 + index * 2, 6 + index * 2) ?: return null
            colors[index * 3] = signedSquare((ac / (19 * 19) - 9) / 9.0) * maximum
            colors[index * 3 + 1] = signedSquare((ac / 19 % 19 - 9) / 9.0) * maximum
            colors[index * 3 + 2] = signedSquare((ac % 19 - 9) / 9.0) * maximum
        }
        val pixels = IntArray(width * height)
        for (y in 0 until height) {
            for (x in 0 until width) {
                var red = 0.0
                var green = 0.0
                var blue = 0.0
                for (row in 0 until rows) {
                    val vertical = cos(PI * y * row / height)
                    for (column in 0 until columns) {
                        val basis = cos(PI * x * column / width) * vertical
                        val index = (column + row * columns) * 3
                        red += colors[index] * basis
                        green += colors[index + 1] * basis
                        blue += colors[index + 2] * basis
                    }
                }
                pixels[y * width + x] =
                    (0xFF shl 24) or (srgb(red) shl 16) or (srgb(green) shl 8) or srgb(blue)
            }
        }
        return pixels
    }

    private fun number(hash: String, start: Int, end: Int): Int? {
        var value = 0
        for (index in start until end) {
            val digit = DIGITS.indexOf(hash[index])
            if (digit < 0) return null
            value = value * 83 + digit
        }
        return value
    }

    private fun linear(value: Int): Double {
        val v = value / 255.0
        return if (v <= 0.04045) v / 12.92 else ((v + 0.055) / 1.055).pow(2.4)
    }

    private fun srgb(value: Double): Int {
        val v = value.coerceIn(0.0, 1.0)
        val encoded = if (v <= 0.0031308) v * 12.92 else 1.055 * v.pow(1 / 2.4) - 0.055
        return (encoded * 255 + 0.5).toInt().coerceIn(0, 255)
    }

    private fun signedSquare(value: Double) = if (value < 0) -(value * value) else value * value
}
