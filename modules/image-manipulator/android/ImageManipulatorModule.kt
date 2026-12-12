package io.github.hyodotdev.crosstive.imagemanipulator

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the ImageManipulator module. */
class ImageManipulatorModule : ImageManipulatorSpec {
    override suspend fun resize(uri: String, maxWidth: UInt, quality: Float): ImageFile =
        withContext(Dispatchers.IO) {
            val path =
                Uri.parse(uri).takeIf { it.scheme == "file" }?.path
                    ?: throw ImageManipulatorError.Unreadable()
            val image = read(path, maxWidth.coerceIn(1u, Int.MAX_VALUE.toUInt()).toInt())
            val directory = File(Crosstive.applicationContext.cacheDir, "crosstive-image-manipulator")
            val file = File(directory, "${UUID.randomUUID()}.jpg")
            try {
                directory.mkdirs()
                val percent = (quality.coerceIn(0f, 1f) * 100).roundToInt()
                file.outputStream().use { image.compress(Bitmap.CompressFormat.JPEG, percent, it) }
            } catch (error: IOException) {
                throw ImageManipulatorError.Failed(error.toString())
            }
            ImageFile(Uri.fromFile(file).toString(), image.width.toUInt(), image.height.toUInt())
        }

    /** The picture, upright and at most [maxWidth] pixels wide. */
    private fun read(path: String, maxWidth: Int): Bitmap {
        val orientation = try {
            ExifInterface(path).getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            )
        } catch (_: IOException) {
            throw ImageManipulatorError.Unreadable()
        }
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(path, options)
        val turned = orientation >= ExifInterface.ORIENTATION_TRANSPOSE
        val width = if (turned) options.outHeight else options.outWidth
        // Skips pixels while decoding, so a large photo never fills the memory.
        options.inSampleSize = Integer.highestOneBit((width / maxWidth).coerceAtLeast(1))
        options.inJustDecodeBounds = false
        val image = BitmapFactory.decodeFile(path, options) ?: throw ImageManipulatorError.Unreadable()
        val scale = minOf(1f, maxWidth.toFloat() / if (turned) image.height else image.width)
        val matrix = Matrix().apply {
            turnUpright(orientation)
            postScale(scale, scale)
        }
        return Bitmap.createBitmap(image, 0, 0, image.width, image.height, matrix, true)
    }

    private fun Matrix.turnUpright(orientation: Int) {
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> postScale(-1f, 1f)

            ExifInterface.ORIENTATION_ROTATE_180 -> postRotate(180f)

            ExifInterface.ORIENTATION_FLIP_VERTICAL -> postScale(1f, -1f)

            ExifInterface.ORIENTATION_TRANSPOSE -> {
                postRotate(90f)
                postScale(-1f, 1f)
            }

            ExifInterface.ORIENTATION_ROTATE_90 -> postRotate(90f)

            ExifInterface.ORIENTATION_TRANSVERSE -> {
                postRotate(270f)
                postScale(-1f, 1f)
            }

            ExifInterface.ORIENTATION_ROTATE_270 -> postRotate(270f)
        }
    }
}
