package io.github.hyodotdev.crosstive.maps

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Typeface
import android.media.ExifInterface
import android.net.Uri
import android.text.TextPaint
import android.util.Base64
import androidx.core.content.ContextCompat
import androidx.core.graphics.createBitmap
import androidx.core.graphics.drawable.toBitmap
import com.facebook.react.modules.network.OkHttpClientProvider
import java.io.ByteArrayInputStream
import java.io.File
import java.io.InputStream
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.Request

/**
 * Draws markers with their names, so that they look the same in every style of
 * a map. The place of a marker is in the middle of its picture.
 */
internal class MarkerArtist(private val context: Context, dark: Boolean) {
    /** Pixels of a point. Not `density`, which a canvas has too. */
    private val dp = context.resources.displayMetrics.density
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
    private val text = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
        textSize = 12 * dp
        typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD)
        textAlign = Paint.Align.CENTER
    }
    private val ink = if (dark) Color.WHITE else Color.rgb(28, 28, 30)
    private val halo = if (dark) Color.rgb(28, 28, 30) else Color.WHITE

    /** A map may show a hundred photos at once, and each is in memory while it is decoded. */
    private val few = Dispatchers.IO.limitedParallelism(6)

    /** How tall each picture a marker shows is for its width, once it is loaded. */
    private val shapes = HashMap<String, Float>()

    /** The pin of [marker], or [picture] in its place, over its name. */
    fun marker(marker: MapMarker, picture: Bitmap?): Bitmap {
        if (picture != null) shapes[marker.imageUri.orEmpty()] = picture.height.toFloat() / picture.width
        val box = box(marker)
        val name = marker.title?.takeIf { it.isNotEmpty() }
        val line = text.fontMetrics.run { descent - ascent }
        val below = max(box.bottom, 0f) + if (name == null) 0f else line + 4 * dp
        val halfWidth = max(box.width() / 2, name?.let { text.measureText(it) / 2 + 3 * dp } ?: 0f)
        val halfHeight = max(-box.top, below) + dp
        return draw(halfWidth + dp, halfHeight) {
            when {
                picture != null -> drawBitmap(picture, null, box, fill)
                marker.imageUri == null -> drawPin(box, parseColor(marker.color) ?: RED)
            }
            if (name != null) drawName(name, max(box.bottom, 0f) + 2 * dp - text.fontMetrics.ascent)
        }
    }

    /** A circle with the number of markers in it. */
    fun group(count: String, color: String): Bitmap {
        val radius = 20 * dp
        return draw(radius, radius) {
            fill.color = Color.WHITE
            drawCircle(0f, 0f, radius, fill)
            fill.color = parseColor(color) ?: RED
            drawCircle(0f, 0f, radius - 2 * dp, fill)
            text.color = Color.WHITE
            drawText(count, 0f, -(text.ascent() + text.descent()) / 2, text)
        }
    }

    /** Whether a finger [x] and [y] pixels from the marker's place is on its picture. */
    fun touches(marker: MapMarker, x: Float, y: Float): Boolean {
        val box = box(marker)
        // At least as large as a finger.
        val reach = 22 * dp
        return abs(x) <= max(box.width() / 2, reach) &&
            abs(y - box.centerY()) <= max(box.height() / 2, reach)
    }

    /** Where the marker is drawn around its place: a pin ends there, and a picture has its middle there. */
    private fun box(marker: MapMarker): RectF {
        val uri = marker.imageUri ?: return RectF(-13 * dp, -36 * dp, 13 * dp, 0f)
        val width = width(marker)
        val height = width * (shapes[uri] ?: 1f)
        return RectF(-width / 2, -height / 2, width / 2, height / 2)
    }

    private fun width(marker: MapMarker) = (marker.imageWidth ?: 40.0).toFloat().coerceIn(1f, 512f) * dp

    /** A picture that reaches [halfWidth] and [halfHeight] from its middle, where [run] has its origin. */
    private fun draw(halfWidth: Float, halfHeight: Float, run: Canvas.() -> Unit): Bitmap {
        val bitmap = createBitmap(ceil(halfWidth).toInt() * 2, ceil(halfHeight).toInt() * 2)
        bitmap.density = context.resources.displayMetrics.densityDpi
        Canvas(bitmap).apply {
            translate(bitmap.width / 2f, bitmap.height / 2f)
            run()
        }
        return bitmap
    }

    private fun Canvas.drawPin(box: RectF, color: Int) {
        val radius = box.width() / 2 - dp
        val middle = box.top + dp + radius
        val pin = Path().apply {
            arcTo(RectF(-radius, middle - radius, radius, middle + radius), 150f, 240f, true)
            quadTo(radius * 0.35f, middle + radius * 1.25f, 0f, box.bottom)
            quadTo(-radius * 0.35f, middle + radius * 1.25f, -radius * 0.866f, middle + radius / 2)
            close()
        }
        fill.color = color
        drawPath(pin, fill)
        fill.color = Color.WHITE
        drawCircle(0f, middle, radius * 0.4f, fill)
        fill.style = Paint.Style.STROKE
        fill.strokeWidth = dp
        drawPath(pin, fill)
        fill.style = Paint.Style.FILL
    }

    private fun Canvas.drawName(name: String, baseline: Float) {
        text.color = halo
        text.style = Paint.Style.STROKE
        text.strokeWidth = 3 * dp
        text.strokeJoin = Paint.Join.ROUND
        drawText(name, 0f, baseline, text)
        text.style = Paint.Style.FILL
        text.color = ink
        drawText(name, 0f, baseline, text)
    }

    /** The picture of [marker], or `null` when there is none. */
    suspend fun load(marker: MapMarker): Bitmap? = try {
        val uri = marker.imageUri.orEmpty()
        when (uri.substringBefore(':', "").lowercase()) {
            "http", "https" -> withContext(Dispatchers.IO) {
                // The client of `fetch` waits for a silent server for good.
                OkHttpClientProvider.getOkHttpClient()
                    .newBuilder()
                    .callTimeout(60, TimeUnit.SECONDS)
                    .build()
                    .newCall(Request.Builder().url(uri).build())
                    .execute()
                    .use { withContext(few) { it.body?.bytes()?.let { decode(it, width(marker)) } } }
            }

            else -> withContext(few) { read(uri)?.let { decode(it, width(marker)) } ?: drawable(uri) }
        }
    } catch (error: CancellationException) {
        throw error
    } catch (_: Exception) {
        null
    } catch (_: OutOfMemoryError) {
        null
    }

    /** The bytes at a [uri] of the device, or `null` for a drawable's name. */
    private fun read(uri: String): ByteArray? = when (uri.substringBefore(':', "").lowercase()) {
        "data" -> Base64.decode(uri.substringAfter(','), Base64.DEFAULT)
        "" -> if (uri.startsWith("/")) File(uri).readBytes() else null
        else -> context.contentResolver.openInputStream(Uri.parse(uri))?.use(InputStream::readBytes)
    }

    /** Decodes a photo no larger than a marker needs it, and turns it upright. */
    private fun decode(bytes: ByteArray, width: Float): Bitmap? {
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        options.inJustDecodeBounds = false
        options.inSampleSize = max(1, (min(options.outWidth, options.outHeight) / width).toInt())
        val picture = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
        val orientation = ExifInterface(ByteArrayInputStream(bytes))
            .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        val degrees = when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f
            ExifInterface.ORIENTATION_ROTATE_180 -> 180f
            ExifInterface.ORIENTATION_ROTATE_270 -> 270f
            else -> return picture
        }
        val turn = Matrix().apply { setRotate(degrees) }
        return Bitmap.createBitmap(picture, 0, 0, picture.width, picture.height, turn, true)
    }

    /** A release build names an app picture by its drawable, as React Native does. */
    @SuppressLint("DiscouragedApi")
    private fun drawable(name: String): Bitmap? = context.resources
        .getIdentifier(name.lowercase().replace('-', '_'), "drawable", context.packageName)
        .takeIf { it != 0 }
        ?.let { ContextCompat.getDrawable(context, it)?.toBitmap() }

    private companion object {
        val RED = Color.rgb(255, 59, 48)
    }
}

/** A color from `#RRGGBB` or `#RRGGBBAA`, or `null`. */
internal fun parseColor(value: String?): Int? {
    val hex = value?.removePrefix("#") ?: return null
    val number = hex.toLongOrNull(16) ?: return null
    return when (hex.length) {
        6 -> (0xFF000000 or number).toInt()
        8 -> ((number and 0xFF) shl 24 or (number shr 8)).toInt()
        else -> null
    }
}
