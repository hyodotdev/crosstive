package io.github.hyodotdev.crosstive.print

import android.app.Presentation
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.media.ImageReader
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.ViewGroup
import android.view.WindowManager
import java.io.ByteArrayOutputStream
import java.io.File
import kotlin.math.ceil
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray

/**
 * Makes a PDF from HTML without a screen. A web view writes a PDF of its own only for the system's
 * print screen: an app cannot create the callbacks its print adapter answers to. So the web view
 * lies on a display that only this module sees, and each page is drawn from it.
 */
internal class HtmlPdf(private val context: Context, private val paper: Paper) {
    /** The density of the display: 160 is one of its pixels to a CSS pixel. */
    private val dpi = (DISPLAY_DPI_PER_SCALE * scale(paper)).roundToInt().coerceAtLeast(1)

    /** Display pixels to a point, and to a CSS pixel. */
    private val perPoint = dpi / DISPLAY_DPI_PER_SCALE
    private val perCssPixel = dpi / 160.0

    private val width = ceil(paper.contentWidth * perPoint).toInt()
    private val height = ceil(paper.contentHeight * perPoint).toInt()

    suspend fun write(html: String, file: File) = withContext(Dispatchers.Main) {
        val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
        // The display draws on only while someone takes its pictures.
        val main = Handler(Looper.getMainLooper())
        reader.setOnImageAvailableListener({ it.acquireLatestImage()?.close() }, main)
        val display = context.getSystemService(DisplayManager::class.java)
            .createVirtualDisplay("crosstive-print", width, height, dpi, reader.surface, 0)
            ?: throw PrintError.Failed("Android made no display to draw on.")
        try {
            val presentation = Presentation(context, display.display)
            val page = WebPage(presentation.context)
            try {
                presentation.window?.setFlags(OUT_OF_THE_WAY, OUT_OF_THE_WAY)
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                    // Android 7 would show it as a window of an activity, which there is none of.
                    presentation.window?.setType(WindowManager.LayoutParams.TYPE_PRIVATE_PRESENTATION)
                }
                presentation.setContentView(page.view, ViewGroup.LayoutParams(width, height))
                presentation.show()
                page.load(html)
                page.run(PageScripts.USE_PRINT_RULES)
                val sheets = JSONArray(page.run(PageScripts.layOut(height / perCssPixel)))
                withContext(Dispatchers.IO) { file.parentFile?.mkdirs() }
                PdfWriter(file.outputStream().buffered(), paper).use { pdf ->
                    for (index in 0 until sheets.length()) {
                        val sheet = sheets.getJSONObject(index)
                        page.run(PageScripts.moveTo(sheet.getDouble("top")))
                        page.settle()
                        val pixels = ceil(sheet.getDouble("height") * perCssPixel).toInt()
                        val picture = draw(page, pixels.coerceIn(1, height))
                        val words = words(sheet.getJSONArray("words"))
                        withContext(Dispatchers.IO) {
                            val shown = picture.height / perPoint
                            pdf.add(encode(picture), shown, words)
                        }
                    }
                }
            } finally {
                presentation.dismiss()
                page.close()
            }
        } catch (error: WindowManager.InvalidDisplayException) {
            throw PrintError.Failed(error.toString())
        } catch (error: WindowManager.BadTokenException) {
            throw PrintError.Failed(error.toString())
        } finally {
            display.release()
            reader.close()
        }
    }

    private fun draw(page: WebPage, height: Int): Bitmap {
        val picture = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        // A PNG of it then holds no transparency, which `PageImage` cannot take.
        picture.setHasAlpha(false)
        picture.eraseColor(Color.WHITE)
        page.view.draw(Canvas(picture))
        return picture
    }

    /** Exact pixels, or a JPEG when a page of photos would make them large. */
    private fun encode(picture: Bitmap): PageImage {
        fun compress(format: Bitmap.CompressFormat): ByteArray {
            val output = ByteArrayOutputStream()
            if (!picture.compress(format, 90, output)) {
                throw PrintError.Failed("Android could not compress a page.")
            }
            return output.toByteArray()
        }
        try {
            val png = compress(Bitmap.CompressFormat.PNG)
            if (png.size <= LARGE_PAGE) PageImage.png(png)?.let { return it }
            return PageImage.jpeg(compress(Bitmap.CompressFormat.JPEG), picture.width, picture.height)
        } finally {
            picture.recycle()
        }
    }

    private fun words(list: JSONArray): List<Word> = (0 until list.length()).map { index ->
        val word = list.getJSONArray(index)

        fun points(at: Int) = word.getDouble(at) * perCssPixel / perPoint
        Word(word.getString(0), points(1), points(2), points(3), points(4))
    }

    private companion object {
        /** A CSS pixel is 3/4 of a point, so one display pixel to a point is 120 dpi. */
        const val DISPLAY_DPI_PER_SCALE = 120.0

        /** Bytes. */
        const val LARGE_PAGE = 1_000_000

        const val OUT_OF_THE_WAY =
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE

        /** Pixels to a point: 216 dots to an inch, fewer on large paper to bound the memory. */
        fun scale(paper: Paper): Double {
            val area = paper.contentWidth * paper.contentHeight
            val longest = maxOf(paper.contentWidth, paper.contentHeight)
            return min(3.0, min(sqrt(8_000_000 / area), 8_000 / longest))
        }
    }
}
