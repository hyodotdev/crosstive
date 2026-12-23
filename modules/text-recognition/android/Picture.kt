package io.github.hyodotdev.crosstive.textrecognition

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import androidx.annotation.RequiresApi
import androidx.exifinterface.media.ExifInterface
import com.google.mlkit.vision.common.InputImage
import java.io.IOException
import java.io.InputStream
import kotlin.math.max

/** Text stays readable at this size, and a larger picture would take hundreds of megabytes. */
private const val LONGEST_SIDE = 4096

/** The smallest side ML Kit takes. */
private const val SHORTEST_SIDE = 32

/** A picture, and the pixels of the file for one pixel of it. */
internal class Picture(private val bitmap: Bitmap, private val rotation: Int, val scale: Double) {
    /** What ML Kit reads, or null for a picture too small to hold text. */
    fun input(): InputImage? {
        if (minOf(bitmap.width, bitmap.height) < SHORTEST_SIDE) return null
        return InputImage.fromBitmap(bitmap, rotation)
    }

    companion object {
        /** Reads the file or content [uri]. Throws when there is no picture. */
        fun open(context: Context, uri: Uri): Picture {
            if (uri.scheme != "file" && uri.scheme != "content") throw TextRecognitionError.ImageUnreadable()
            try {
                return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    decode(context, uri)
                } else {
                    decodeOld(context, uri)
                }
            } catch (_: IOException) {
                throw TextRecognitionError.ImageUnreadable()
            } catch (_: SecurityException) {
                // Another app's file, or one this app may no longer read.
                throw TextRecognitionError.ImageUnreadable()
            }
        }

        /** The decoder turns the picture the way it is shown. */
        @RequiresApi(Build.VERSION_CODES.P)
        private fun decode(context: Context, uri: Uri): Picture {
            var longest = 0
            val source = ImageDecoder.createSource(context.contentResolver, uri)
            val bitmap = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                longest = max(info.size.width, info.size.height)
                decoder.setTargetSampleSize(sample(longest))
                // ML Kit reads the pixels, which a hardware bitmap keeps from it.
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            }
            return Picture(bitmap, 0, longest.toDouble() / max(bitmap.width, bitmap.height))
        }

        private fun decodeOld(context: Context, uri: Uri): Picture {
            fun <T> read(use: (InputStream) -> T): T {
                val stream = context.contentResolver.openInputStream(uri)
                return (stream ?: throw IOException("Nothing at $uri")).use(use)
            }
            val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            read { BitmapFactory.decodeStream(it, null, size) }
            val longest = max(size.outWidth, size.outHeight)
            if (longest <= 0) throw IOException("Not a picture")
            val options = BitmapFactory.Options().apply { inSampleSize = sample(longest) }
            val bitmap = read { BitmapFactory.decodeStream(it, null, options) }
                ?: throw IOException("Not a picture")
            val rotation = read { ExifInterface(it).rotationDegrees }
            return Picture(bitmap, rotation, longest.toDouble() / max(bitmap.width, bitmap.height))
        }

        /** The power of two that brings [longest] down to [LONGEST_SIDE]. */
        private fun sample(longest: Int): Int {
            var sample = 1
            while (longest / sample > LONGEST_SIDE) sample *= 2
            return sample
        }
    }
}
