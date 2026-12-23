package io.github.hyodotdev.crosstive.widgets

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.Shader
import android.media.ExifInterface
import android.net.Uri
import android.util.AtomicFile
import java.io.File
import java.io.IOException
import java.net.URL
import java.util.UUID
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

private const val TIMEOUT_MS = 10_000

/** Enough for the largest widget of a phone. */
private const val LARGEST_BACKGROUND = 1000

/** A picture that is newer may belong to a `show` that still runs. */
private const val UNUSED_AFTER_MS = 60_000

/** What each widget shows, kept for when the launcher asks while the app is closed. */
internal object StoredWidgets {
    private var lastCall = 0

    /** The last call that did its work, by widget. */
    private val done = mutableMapOf<String, Int>()

    /** The number of a `show` or `clear`, of which the last one wins, whichever has its pictures first. */
    @Synchronized
    fun nextCall(): Int = ++lastCall

    private fun directory(context: Context) = File(context.filesDir, "crosstive-widgets")

    private fun pictures(context: Context) = File(directory(context), "pictures")

    private fun file(context: Context, widget: String) = AtomicFile(File(directory(context), "$widget.json"))

    fun picture(context: Context, name: String): Bitmap? =
        BitmapFactory.decodeFile(File(pictures(context), name).path)

    /** Saves the faces, with the names of saved pictures in place of their addresses. */
    fun save(context: Context, widget: String, faces: List<WidgetFace>, call: Int) {
        pictures(context).mkdirs()
        val saved = faces.map { face ->
            val picture = face.backgroundUri?.let { store(context, it, LARGEST_BACKGROUND, round = false) }
            face.copy(backgroundUri = picture, rows = face.rows.map { row -> row.stored(context) })
        }
        ifNewest(widget, call) { write(context, widget, saved) }
        deleteUnused(context)
    }

    @Synchronized
    private fun ifNewest(widget: String, call: Int, work: () -> Unit) {
        if (call < (done[widget] ?: 0)) return
        work()
        done[widget] = call
    }

    private fun write(context: Context, widget: String, saved: List<WidgetFace>) {
        val file = file(context, widget)
        try {
            val stream = file.startWrite()
            stream.write(JSONArray(saved.map { it.json() }).toString().toByteArray())
            file.finishWrite(stream)
        } catch (error: IOException) {
            throw WidgetsError.Failed(error.message ?: "The widget could not be saved.")
        }
    }

    private fun WidgetRow.stored(context: Context): WidgetRow {
        val density = context.resources.displayMetrics.density
        return copy(
            items = items.map { item ->
                val height = ((item.size ?: DEFAULT_PICTURE) * density).toInt()
                item.copy(imageUri = item.imageUri?.let { store(context, it, height, round = true) })
            }
        )
    }

    @Synchronized
    fun load(context: Context, widget: String): List<WidgetFace>? = try {
        val faces = JSONArray(file(context, widget).readFully().decodeToString())
        List(faces.length()) { face(faces.getJSONObject(it)) }
    } catch (_: IOException) {
        null
    } catch (_: JSONException) {
        null
    }

    fun delete(context: Context, widget: String, call: Int) {
        ifNewest(widget, call) { file(context, widget).delete() }
        deleteUnused(context)
    }

    @Synchronized
    private fun deleteUnused(context: Context) {
        val used = HomeWidget.all(context).keys.flatMap { load(context, it).orEmpty() }.flatMap { face ->
            face.rows.flatMap { it.items }.map { it.imageUri } + face.backgroundUri
        }
        val old = System.currentTimeMillis() - UNUSED_AFTER_MS
        pictures(context).listFiles()?.filter { it.name !in used && it.lastModified() < old }
            ?.forEach { it.delete() }
    }

    /** Saves a copy whose height, or for a background whose smaller side, is `side`. */
    private fun store(context: Context, uri: String, side: Int, round: Boolean): String {
        val bytes = try {
            read(Uri.parse(uri), uri)
        } catch (_: IOException) {
            null
        } catch (_: SecurityException) {
            null
        }
        val picture = bytes?.let { decode(it, side) } ?: throw WidgetsError.ImageUnreadable()
        val base = if (round) picture.height else minOf(picture.width, picture.height)
        val scale = if (round) side.toFloat() / base else minOf(1f, side.toFloat() / base)
        val scaled = Bitmap.createScaledBitmap(
            picture,
            maxOf(1, (picture.width * scale).toInt()),
            maxOf(1, (picture.height * scale).toInt()),
            true
        )
        val name = "${UUID.randomUUID()}.png"
        File(pictures(context), name).outputStream().use {
            (if (round) scaled.rounded() else scaled).compress(Bitmap.CompressFormat.PNG, 100, it)
        }
        return name
    }

    private fun decode(bytes: ByteArray, side: Int): Bitmap? {
        val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        options.inJustDecodeBounds = false
        options.inSampleSize = 1
        while (minOf(options.outWidth, options.outHeight) / (options.inSampleSize * 2) >= side) {
            options.inSampleSize *= 2
        }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)?.upright(bytes)
    }

    /** Turns a picture the way the camera was held, which Android leaves to the app. */
    private fun Bitmap.upright(bytes: ByteArray): Bitmap {
        val orientation = try {
            ExifInterface(bytes.inputStream())
                .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        } catch (_: IOException) {
            ExifInterface.ORIENTATION_NORMAL
        }
        val degrees = when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f
            ExifInterface.ORIENTATION_ROTATE_180 -> 180f
            ExifInterface.ORIENTATION_ROTATE_270 -> 270f
            else -> return this
        }
        return Bitmap.createBitmap(this, 0, 0, width, height, Matrix().apply { postRotate(degrees) }, true)
    }

    private fun Bitmap.rounded(): Bitmap {
        val result = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.shader = BitmapShader(this, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP)
        val radius = height / 6f
        Canvas(result).drawRoundRect(0f, 0f, width.toFloat(), height.toFloat(), radius, radius, paint)
        return result
    }

    private fun read(parsed: Uri, uri: String): ByteArray? = when (parsed.scheme?.lowercase()) {
        "file" -> {
            File(parsed.path.orEmpty()).readBytes()
        }

        "https" -> {
            val connection = URL(uri).openConnection()
            connection.connectTimeout = TIMEOUT_MS
            connection.readTimeout = TIMEOUT_MS
            connection.getInputStream().use { it.readBytes() }
        }

        else -> {
            null
        }
    }
}

internal const val DEFAULT_PICTURE = 40.0

private fun WidgetFace.json() = JSONObject()
    .putOpt("sizes", sizes?.let { sizes -> JSONArray(sizes.map { it.name }) })
    .putOpt("fromMs", fromMs)
    .put("rows", JSONArray(rows.map { it.json() }))
    .putOpt("background", background)
    .putOpt("backgroundDark", backgroundDark)
    .putOpt("backgroundUri", backgroundUri)
    .putOpt("url", url)

private fun WidgetRow.json() = JSONObject()
    .put("items", JSONArray(items.map { it.json() }))
    .putOpt("align", align?.name)
    .putOpt("fill", fill)

private fun WidgetItem.json() = JSONObject()
    .putOpt("text", text)
    .putOpt("symbol", symbol)
    .putOpt("imageUri", imageUri)
    .putOpt("untilMs", untilMs)
    .putOpt("sinceMs", sinceMs)
    .putOpt("progress", progress)
    .putOpt("ring", ring)
    .putOpt("size", size)
    .putOpt("weight", weight?.name)
    .putOpt("color", color)
    .putOpt("colorDark", colorDark)
    .putOpt("lines", lines?.toInt())
    .putOpt("url", url)

private fun face(json: JSONObject) = WidgetFace(
    sizes = json.optJSONArray("sizes")?.let { sizes ->
        List(sizes.length()) { index -> sizes.getString(index) }
            .mapNotNull { name -> WidgetSize.entries.find { it.name == name } }
    },
    fromMs = json.number("fromMs"),
    rows = json.getJSONArray("rows").let { rows -> List(rows.length()) { row(rows.getJSONObject(it)) } },
    background = json.text("background"),
    backgroundDark = json.text("backgroundDark"),
    backgroundUri = json.text("backgroundUri"),
    url = json.text("url")
)

private fun row(json: JSONObject) = WidgetRow(
    items = json.getJSONArray("items").let { items ->
        List(items.length()) { item(items.getJSONObject(it)) }
    },
    align = json.text("align")?.let { name -> WidgetAlign.entries.find { it.name == name } },
    fill = json.optBoolean("fill")
)

private fun item(json: JSONObject) = WidgetItem(
    text = json.text("text"),
    symbol = json.text("symbol"),
    imageUri = json.text("imageUri"),
    untilMs = json.number("untilMs"),
    sinceMs = json.number("sinceMs"),
    progress = json.number("progress"),
    ring = json.optBoolean("ring"),
    size = json.number("size"),
    weight = json.text("weight")?.let { name -> WidgetWeight.entries.find { it.name == name } },
    color = json.text("color"),
    colorDark = json.text("colorDark"),
    lines = if (json.has("lines")) json.getInt("lines").toUInt() else null,
    url = json.text("url")
)

private fun JSONObject.text(name: String) = if (has(name)) getString(name) else null

private fun JSONObject.number(name: String) = if (has(name)) getDouble(name) else null
