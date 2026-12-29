package io.github.hyodotdev.crosstive.imagemanipulator

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.net.Uri
import android.os.Build
import androidx.exifinterface.media.ExifInterface
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlin.math.sin
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the ImageManipulator module. */
class ImageManipulatorModule : ImageManipulatorSpec {
    override suspend fun resize(uri: String, maxWidth: UInt, quality: Float): ImageFile = inBackground {
        val image = read(uri, maxWidth.coerceIn(1u, Int.MAX_VALUE.toUInt()).toInt())
        write(image, ImageFormat.JPEG, quality)
    }

    override suspend fun edit(uri: String, steps: List<EditStep>, options: EditOptions): ImageFile =
        inBackground {
            val image = steps.foldIndexed(read(uri, Int.MAX_VALUE)) { index, image, step ->
                apply(step, image, index + 1)
            }
            write(image, options.format ?: ImageFormat.JPEG, options.quality ?: 0.8f)
        }

    private suspend fun inBackground(make: () -> ImageFile): ImageFile = withContext(Dispatchers.IO) {
        try {
            make()
        } catch (_: OutOfMemoryError) {
            throw ImageManipulatorError.Failed("There is not enough memory for the picture.")
        }
    }

    private fun apply(step: EditStep, image: Bitmap, number: Int): Bitmap {
        fun invalid(reason: String) = ImageManipulatorError.InvalidInput("Step $number: $reason")
        val width = image.width
        val height = image.height
        return when (step) {
            is EditStep.Crop -> {
                if (step.width == 0u || step.height == 0u) throw invalid("the part has no pixels.")
                val right = step.x.toLong() + step.width.toLong()
                val bottom = step.y.toLong() + step.height.toLong()
                if (right > width || bottom > height) {
                    throw invalid(
                        "the part is outside of the picture, which is $width x $height."
                    )
                }
                Bitmap.createBitmap(
                    image,
                    step.x.toInt(),
                    step.y.toInt(),
                    step.width.toInt(),
                    step.height.toInt()
                )
            }

            is EditStep.Rotate -> {
                if (!step.degrees.isFinite()) throw invalid("`degrees` is not a number.")
                val degrees = step.degrees % 360
                val angle = Math.toRadians(degrees)
                // A quarter turn has a sine that is a little off 0 or 1, which rounding hides.
                val newWidth = (abs(width * cos(angle)) + abs(height * sin(angle))).roundToInt()
                val newHeight = (abs(width * sin(angle)) + abs(height * cos(angle))).roundToInt()
                draw(image, newWidth, newHeight) {
                    postTranslate(-width / 2f, -height / 2f)
                    postRotate(degrees.toFloat())
                    postTranslate(newWidth / 2f, newHeight / 2f)
                }
            }

            is EditStep.Flip -> draw(image, width, height) {
                when (step.direction) {
                    FlipDirection.HORIZONTAL -> postScale(-1f, 1f, width / 2f, 0f)
                    FlipDirection.VERTICAL -> postScale(1f, -1f, 0f, height / 2f)
                }
            }

            is EditStep.Resize -> {
                if (step.width == null && step.height == null) {
                    throw invalid("a resize needs a `width` or a `height`.")
                }
                val newWidth = step.width?.toLong() ?: following(width, step.height, height)
                val newHeight = step.height?.toLong() ?: following(height, step.width, width)
                if (newWidth !in 1..LONGEST_SIDE || newHeight !in 1..LONGEST_SIDE) {
                    throw invalid("a side must be from 1 to $LONGEST_SIDE pixels.")
                }
                resized(image, newWidth.toInt(), newHeight.toInt())
            }
        }
    }

    /** The length of [side] when [given] replaces [other]. */
    private fun following(side: Int, given: UInt?, other: Int): Long =
        (side.toDouble() * (given ?: 0u).toDouble() / other).roundToLong().coerceAtLeast(1)

    /** Halves the picture until it is near the size, since one large step skips pixels. */
    private fun resized(image: Bitmap, width: Int, height: Int): Bitmap {
        var near = image
        while (near.width >= width * 2 && near.height >= height * 2) {
            near = Bitmap.createScaledBitmap(near, near.width / 2, near.height / 2, true)
        }
        return Bitmap.createScaledBitmap(near, width, height, true)
    }

    /** A picture of this size with [image] on it, moved by the matrix. */
    private fun draw(image: Bitmap, width: Int, height: Int, move: Matrix.() -> Unit): Bitmap {
        val space = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) image.colorSpace else null
        val result = if (space != null) {
            Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888, true, space)
        } else {
            Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        }
        Canvas(result).drawBitmap(
            image,
            Matrix().apply(move),
            Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
        )
        return result
    }

    private fun write(image: Bitmap, format: ImageFormat, quality: Float): ImageFile {
        val percent = (quality.coerceIn(0f, 1f) * 100).roundToInt()
        val (encoder, ending) = when (format) {
            ImageFormat.JPEG -> Bitmap.CompressFormat.JPEG to "jpg"
            ImageFormat.PNG -> Bitmap.CompressFormat.PNG to "png"
            ImageFormat.WEBP -> webp to "webp"
        }
        val directory = File(Crosstive.applicationContext.cacheDir, "crosstive-image-manipulator")
        val file = File(directory, "${UUID.randomUUID()}.$ending")
        try {
            directory.mkdirs()
            val opaque = if (format == ImageFormat.JPEG && image.hasAlpha()) onWhite(image) else image
            val isWritten = file.outputStream().use { opaque.compress(encoder, percent, it) }
            // Such as a WebP with a side of more than 16383 pixels, or a full disk.
            if (!isWritten) throw IOException("Android could not write the picture.")
        } catch (error: IOException) {
            file.delete()
            throw ImageManipulatorError.Failed(error.message ?: error.toString())
        }
        return ImageFile(Uri.fromFile(file).toString(), image.width.toUInt(), image.height.toUInt())
    }

    // Before Android 11 the one WebP encoder is lossy below 100 percent.
    @Suppress("DEPRECATION")
    private val webp =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Bitmap.CompressFormat.WEBP_LOSSY
        } else {
            Bitmap.CompressFormat.WEBP
        }

    /** The picture over white where it is transparent, which a JPEG cannot be. */
    private fun onWhite(image: Bitmap): Bitmap {
        val result = Bitmap.createBitmap(image.width, image.height, Bitmap.Config.ARGB_8888)
        Canvas(result).run {
            drawColor(Color.WHITE)
            drawBitmap(image, 0f, 0f, null)
        }
        return result
    }

    /** The picture, upright and at most [maxWidth] pixels wide. */
    private fun read(uri: String, maxWidth: Int): Bitmap {
        val path = Uri.parse(uri).takeIf { it.scheme == "file" }?.path
            ?: throw ImageManipulatorError.Unreadable()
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

    private companion object {
        const val LONGEST_SIDE = 16384
    }
}
