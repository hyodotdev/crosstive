package io.github.hyodotdev.crosstive.widgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProviderInfo
import android.content.Context
import android.content.Intent
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.text.SpannableString
import android.text.Spanned
import android.text.style.StyleSpan
import android.text.style.TypefaceSpan
import android.util.SizeF
import android.util.TypedValue
import android.view.Gravity
import android.widget.RemoteViews
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.math.sqrt

/** From this width on a widget is `Medium`, and from this height on such a one is `Large`, in dp. */
private const val MEDIUM_WIDTH = 250f
private const val LARGE_HEIGHT = 240f

/** The smallest a launcher gives. */
private const val LEAST = 40f

/** The launcher draws the widgets, from descriptions of views that the app hands to it. */
internal object WidgetDrawing {
    /** One at a time, so the launcher ends with what was saved last. */
    @Synchronized
    fun draw(context: Context, widget: String) {
        val provider = HomeWidget.all(context)[widget] ?: return
        val manager = AppWidgetManager.getInstance(context)
        val ids = manager.getAppWidgetIds(provider)
        val faces = StoredWidgets.load(context, widget)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val views = views(context, widget, faces, null)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                // Where people pick a widget. Android takes only a few of these an hour.
                manager.setWidgetPreview(provider, AppWidgetProviderInfo.WIDGET_CATEGORY_HOME_SCREEN, views)
            }
            if (ids.isNotEmpty()) manager.updateAppWidget(ids, views)
        } else {
            for (id in ids) manager.updateAppWidget(id, views(context, widget, faces, size(manager, id)))
        }
        if (ids.isEmpty()) return
        faces?.nextChange(System.currentTimeMillis())
            ?.let { drawAgain(context, provider.className, ids, it) }
    }

    /** What the launcher shows when it asks the user to add [widget], in the size it starts with. */
    fun preview(context: Context, widget: String): RemoteViews {
        val info = information(context, widget)
        val density = context.resources.displayMetrics.density
        val size = size((info?.minWidth ?: 0) / density, (info?.minHeight ?: 0) / density)
        return views(context, widget, StoredWidgets.load(context, widget), size)
    }

    /** The views for one [size], or for all: the launcher then picks, also when its size changes. */
    private fun views(
        context: Context,
        widget: String,
        faces: List<WidgetFace>?,
        size: WidgetSize?
    ): RemoteViews {
        val now = System.currentTimeMillis()
        val drawing = FaceDrawing(context, now)

        fun views(size: WidgetSize): RemoteViews = when (val face = faces?.faceFor(size, now)) {
            null -> drawing.title(information(context, widget)?.loadLabel(context.packageManager) ?: widget)
            else -> drawing.face(face)
        }
        if (size != null || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            return views(size ?: WidgetSize.SMALL)
        }
        return RemoteViews(
            mapOf(
                SizeF(LEAST, LEAST) to views(WidgetSize.SMALL),
                SizeF(MEDIUM_WIDTH, LEAST) to views(WidgetSize.MEDIUM),
                SizeF(MEDIUM_WIDTH, LARGE_HEIGHT) to views(WidgetSize.LARGE)
            )
        )
    }

    private fun information(context: Context, widget: String): AppWidgetProviderInfo? {
        val provider = HomeWidget.all(context)[widget]
        return AppWidgetManager.getInstance(context).installedProviders.find { it.provider == provider }
    }

    /** The size of a copy while the phone stands upright. */
    fun size(manager: AppWidgetManager, id: Int): WidgetSize {
        val options = manager.getAppWidgetOptions(id)
        return size(
            options.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).toFloat(),
            options.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).toFloat()
        )
    }

    private fun size(width: Float, height: Float) = when {
        width < MEDIUM_WIDTH -> WidgetSize.SMALL
        height < LARGE_HEIGHT -> WidgetSize.MEDIUM
        else -> WidgetSize.LARGE
    }

    /** An exact time would need a permission, so Android may be some minutes late. */
    private fun drawAgain(context: Context, provider: String, ids: IntArray, at: Long) {
        val intent = Intent(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
            .setClassName(context, provider)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids)
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        context.getSystemService(AlarmManager::class.java)
            .set(AlarmManager.RTC, at, PendingIntent.getBroadcast(context, 0, intent, flags))
    }
}

private class FaceDrawing(private val context: Context, private val now: Long) {
    /** What the pictures of a widget may still take, in bytes: Android refuses more than 6 for a pixel of the screen. */
    private var room = context.resources.displayMetrics.let { 6L * it.widthPixels * it.heightPixels }

    /** By their names, because a picture that more than one size shows counts only once. */
    private val pictures = mutableMapOf<String, Bitmap?>()

    private val light = context.inMode(Configuration.UI_MODE_NIGHT_NO)
    private val dark = context.inMode(Configuration.UI_MODE_NIGHT_YES)
    private val isDark = context.resources.configuration.uiMode and
        Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES

    /** What a widget shows before the app says anything. */
    fun title(title: String): RemoteViews {
        val item = WidgetItem(
            text = title, symbol = null, imageUri = null, untilMs = null, sinceMs = null,
            progress = null, ring = null, size = null, weight = WidgetWeight.MEDIUM, color = null,
            colorDark = null, lines = 2u, url = null
        )
        return face(
            WidgetFace(
                sizes = null,
                fromMs = null,
                background = null,
                backgroundDark = null,
                backgroundUri = null,
                url = null,
                rows = listOf(WidgetRow(listOf(item), WidgetAlign.CENTER, fill = true))
            )
        )
    }

    fun face(face: WidgetFace): RemoteViews {
        val views = views(R.layout.crosstive_widget)
        val background = Shade(face.background, face.backgroundDark, R.color.crosstive_widget_background)
        views.setColor(R.id.crosstive_widget_color, "setColorFilter", background)
        val picture = face.backgroundUri?.let(::load)
        // The launcher keeps the views of the last face, and changes only what this one says.
        views.setImageViewBitmap(R.id.crosstive_widget_picture, picture)
        views.setOnClickPendingIntent(android.R.id.background, opening(face.url))
        views.removeAllViews(R.id.crosstive_widget_rows)
        for (row in face.rows) views.addView(R.id.crosstive_widget_rows, row(row))
        return views
    }

    private fun row(row: WidgetRow): RemoteViews {
        val layout = when (row.fill) {
            true -> R.layout.crosstive_widget_row_fill
            else -> R.layout.crosstive_widget_row
        }
        val views = views(layout)
        val gravity = when (row.align) {
            WidgetAlign.CENTER -> Gravity.CENTER_HORIZONTAL
            WidgetAlign.END -> Gravity.END
            else -> Gravity.START
        }
        views.setInt(R.id.crosstive_widget_items, "setGravity", gravity or Gravity.CENTER_VERTICAL)
        val items = row.items.mapNotNull { item ->
            item(item)?.also { drawn ->
                item.url?.let { drawn.setOnClickPendingIntent(ITEM, opening(it)) }
            }
        }
        for ((index, item) in items.withIndex()) {
            if (index > 0 && row.align == WidgetAlign.APART) {
                views.addView(R.id.crosstive_widget_items, views(R.layout.crosstive_widget_space))
            }
            views.addView(R.id.crosstive_widget_items, item)
        }
        return views
    }

    /** `null` for a symbol, which only iOS has. */
    private fun item(item: WidgetItem): RemoteViews? {
        val text = item.text
        val until = item.untilMs
        val since = item.sinceMs
        val progress = item.progress
        return when {
            text != null -> text(item, text)
            until != null && until <= now -> text(item, "00:00")
            until != null -> time(item, until.toLong(), down = true)
            since != null -> time(item, since.toLong(), down = false)
            progress != null && item.ring == true -> ring(item, progress)
            progress != null -> bar(item, progress)
            else -> item.imageUri?.let(::load)?.let(::picture)
        }
    }

    private fun text(item: WidgetItem, text: String): RemoteViews {
        val styled = SpannableString(text)
        val style = when (item.weight) {
            WidgetWeight.BOLD -> StyleSpan(android.graphics.Typeface.BOLD)
            WidgetWeight.MEDIUM -> TypefaceSpan("sans-serif-medium")
            else -> null
        }
        style?.let { styled.setSpan(it, 0, text.length, Spanned.SPAN_INCLUSIVE_EXCLUSIVE) }
        val views = letters(R.layout.crosstive_widget_text, item)
        views.setTextViewText(ITEM, styled)
        views.setInt(ITEM, "setMaxLines", (item.lines ?: 1u).toInt())
        return views
    }

    private fun time(item: WidgetItem, time: Long, down: Boolean): RemoteViews {
        val views = letters(R.layout.crosstive_widget_time, item)
        views.setChronometer(ITEM, SystemClock.elapsedRealtime() + time - now, null, true)
        views.setChronometerCountDown(ITEM, down)
        return views
    }

    private fun letters(layout: Int, item: WidgetItem): RemoteViews {
        val views = views(layout)
        views.setTextViewTextSize(ITEM, TypedValue.COMPLEX_UNIT_SP, (item.size ?: 15.0).toFloat())
        views.setColor(ITEM, "setTextColor", item.shade(R.color.crosstive_widget_text))
        return views
    }

    private fun load(name: String): Bitmap? =
        pictures.getOrPut(name) { StoredWidgets.picture(context, name)?.let(::fitted) }

    /** Takes half of the room at most, so there is always some for the next one. */
    private fun fitted(bitmap: Bitmap): Bitmap {
        val scale = sqrt(room / 2.0 / bitmap.allocationByteCount)
        val fitting = if (scale >= 1) {
            bitmap
        } else {
            val width = (bitmap.width * scale).toInt().coerceAtLeast(1)
            val height = (bitmap.height * scale).toInt().coerceAtLeast(1)
            // The density keeps the size it is shown in.
            Bitmap.createScaledBitmap(bitmap, width, height, true).also {
                it.density = (bitmap.density * scale).toInt().coerceAtLeast(1)
            }
        }
        room -= fitting.allocationByteCount
        return fitting
    }

    private fun picture(picture: Bitmap): RemoteViews {
        val views = views(R.layout.crosstive_widget_image)
        views.setImageViewBitmap(ITEM, picture)
        return views
    }

    private fun bar(item: WidgetItem, progress: Double): RemoteViews {
        val views = views(R.layout.crosstive_widget_bar)
        views.setProgressBar(ITEM, 1000, (progress * 1000).toInt(), false)
        // Before Android 12 a bar keeps its height and the color of the system.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val shade = item.shade(R.color.crosstive_widget_accent)
            views.setColorStateList(ITEM, "setProgressTintList", shade.light.list(), shade.dark.list())
            views.setColorStateList(
                ITEM,
                "setProgressBackgroundTintList",
                shade.light.faint().list(),
                shade.dark.faint().list()
            )
            views.setViewLayoutHeight(ITEM, (item.size ?: 6.0).toFloat(), TypedValue.COMPLEX_UNIT_DIP)
        }
        return views
    }

    private fun ring(item: WidgetItem, progress: Double): RemoteViews {
        val views = views(R.layout.crosstive_widget_image)
        val shade = item.shade(R.color.crosstive_widget_accent)
        val side = ((item.size ?: DEFAULT_PICTURE) * context.resources.displayMetrics.density).toInt()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            views.setIcon(
                ITEM,
                "setImageIcon",
                Icon.createWithBitmap(ring(side, progress, shade.light)),
                Icon.createWithBitmap(ring(side, progress, shade.dark))
            )
        } else {
            views.setImageViewBitmap(ITEM, ring(side, progress, if (isDark) shade.dark else shade.light))
        }
        return views
    }

    private fun ring(side: Int, progress: Double, color: Int): Bitmap {
        val bitmap = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
        bitmap.density = context.resources.displayMetrics.densityDpi
        val paint = Paint(Paint.ANTI_ALIAS_FLAG)
        paint.style = Paint.Style.STROKE
        paint.strokeCap = Paint.Cap.ROUND
        paint.strokeWidth = side / 8f
        val (start, end) = paint.strokeWidth / 2 to side - paint.strokeWidth / 2
        val canvas = Canvas(bitmap)
        paint.color = color.faint()
        canvas.drawArc(start, start, end, end, 0f, 360f, false, paint)
        paint.color = color
        if (progress > 0) {
            canvas.drawArc(start, start, end, end, -90f, (progress * 360).toFloat(), false, paint)
        }
        return fitted(bitmap)
    }

    private fun views(layout: Int) = RemoteViews(context.packageName, layout)

    private fun opening(url: String?): PendingIntent? {
        val intent = Crosstive.launchIntent() ?: return null
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
        if (url != null) intent.setAction(Intent.ACTION_VIEW).setData(Uri.parse(url))
        val flags = PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        return PendingIntent.getActivity(context, 0, intent, flags)
    }

    /** A color for each mode of the device. */
    private inner class Shade(color: String?, colorDark: String?, default: Int) {
        val light = color?.let(Color::parseColor) ?: this@FaceDrawing.light.getColor(default)
        val dark = (colorDark ?: color)?.let(Color::parseColor) ?: this@FaceDrawing.dark.getColor(default)
    }

    private fun WidgetItem.shade(default: Int) = Shade(color, colorDark, default)

    private fun RemoteViews.setColor(id: Int, method: String, shade: Shade) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            setColorInt(id, method, shade.light, shade.dark)
        } else {
            setInt(id, method, if (isDark) shade.dark else shade.light)
        }
    }

    private companion object {
        val ITEM = R.id.crosstive_widget_item
    }
}

private fun Context.inMode(mode: Int): Context {
    val configuration = Configuration(resources.configuration)
    configuration.uiMode =
        configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK.inv() or mode
    return createConfigurationContext(configuration)
}

private fun Int.list() = ColorStateList.valueOf(this)

/** The part of a bar or ring that is not done. */
private fun Int.faint() = this and 0x00FFFFFF or 0x40000000
