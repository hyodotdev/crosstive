package io.github.hyodotdev.crosstive.print

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.media.ExifInterface
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.pdf.PrintedPdfDocument
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.io.OutputStream
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** Passes every call to [document] and reports when the print screen is done with it. */
internal class WatchedAdapter(private val document: PrintDocumentAdapter, private val finished: () -> Unit) :
    PrintDocumentAdapter() {
    override fun onStart() = document.onStart()

    override fun onLayout(
        old: PrintAttributes?,
        new: PrintAttributes,
        cancelled: CancellationSignal?,
        callback: LayoutResultCallback,
        extras: Bundle?
    ) = document.onLayout(old, new, cancelled, callback, extras)

    override fun onWrite(
        pages: Array<out PageRange>,
        target: ParcelFileDescriptor,
        cancelled: CancellationSignal?,
        callback: WriteResultCallback
    ) = document.onWrite(pages, target, cancelled, callback)

    override fun onFinish() {
        document.onFinish()
        finished()
    }
}

/** A document whose pages are written away from the main thread. */
internal abstract class FileAdapter(private val name: String, private val pages: Int, private val type: Int) :
    PrintDocumentAdapter() {
    protected abstract fun write(output: OutputStream)

    /** Whether the pages depend on the paper. */
    protected abstract fun layOut(attributes: PrintAttributes): Boolean

    override fun onLayout(
        old: PrintAttributes?,
        new: PrintAttributes,
        cancelled: CancellationSignal?,
        callback: LayoutResultCallback,
        extras: Bundle?
    ) {
        if (cancelled?.isCanceled == true) return callback.onLayoutCancelled()
        val changed = layOut(new) && old != new
        val info = PrintDocumentInfo.Builder(name).setContentType(type).setPageCount(pages).build()
        callback.onLayoutFinished(info, changed)
    }

    override fun onWrite(
        pages: Array<out PageRange>,
        target: ParcelFileDescriptor,
        cancelled: CancellationSignal?,
        callback: WriteResultCallback
    ) {
        val writing = Crosstive.scope.launch(Dispatchers.IO) {
            try {
                ParcelFileDescriptor.AutoCloseOutputStream(target).use(::write)
                if (cancelled?.isCanceled == true) throw CancellationException()
                callback.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
            } catch (_: CancellationException) {
                callback.onWriteCancelled()
            } catch (error: Exception) {
                val stopped = cancelled?.isCanceled == true
                if (stopped) callback.onWriteCancelled() else callback.onWriteFailed(error.message)
            }
        }
        // Closing the file ends a copy that is running.
        cancelled?.setOnCancelListener { if (writing.isActive) target.close() }
    }
}

/** Prints a PDF as it is. */
internal class PdfAdapter(private val file: File, name: String, pages: Int) :
    FileAdapter(name, pages, PrintDocumentInfo.CONTENT_TYPE_DOCUMENT) {
    override fun layOut(attributes: PrintAttributes) = false

    override fun write(output: OutputStream) {
        file.inputStream().use { it.copyTo(output) }
    }
}

/** Prints a picture, as large as fits inside the printer's margins, in the middle of one page. */
internal class PictureAdapter(private val context: Context, private val file: File, name: String) :
    FileAdapter(name, 1, PrintDocumentInfo.CONTENT_TYPE_PHOTO) {
    @Volatile
    private lateinit var attributes: PrintAttributes

    override fun layOut(attributes: PrintAttributes): Boolean {
        this.attributes = attributes
        return true
    }

    override fun write(output: OutputStream) {
        val document = PrintedPdfDocument(context, attributes)
        try {
            val area = RectF(document.pageContentRect)
            val longest = maxOf(area.width(), area.height()) * DOTS_PER_POINT
            // A document cannot close with a page open, so the picture comes first.
            val picture = readPicture(file, longest.toInt().coerceAtLeast(1))
            val page = document.startPage(1)
            val fit = Matrix().apply {
                val bounds = RectF(0f, 0f, picture.width.toFloat(), picture.height.toFloat())
                setRectToRect(bounds, area, Matrix.ScaleToFit.CENTER)
            }
            page.canvas.drawBitmap(picture, fit, Paint(Paint.FILTER_BITMAP_FLAG))
            document.finishPage(page)
            document.writeTo(output)
        } finally {
            document.close()
        }
    }

    private companion object {
        /** 300 dots to an inch. */
        const val DOTS_PER_POINT = 300f / 72f
    }
}

/** The picture in [file], upright, with its longer side at about [longest] pixels. */
@Throws(IOException::class)
internal fun readPicture(file: File, longest: Int): Bitmap {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        return ImageDecoder.decodeBitmap(ImageDecoder.createSource(file)) { decoder, info, _ ->
            // A PDF cannot draw a bitmap that lives in graphics memory.
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            decoder.setTargetSampleSize(sample(info.size.width, info.size.height, longest))
        }
    }
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.path, options)
    options.inSampleSize = sample(options.outWidth, options.outHeight, longest)
    options.inJustDecodeBounds = false
    val stored = BitmapFactory.decodeFile(file.path, options)
        ?: throw IOException("The picture could not be read.")
    val turn = Matrix()
    when (ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) {
        ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> turn.setScale(-1f, 1f)

        ExifInterface.ORIENTATION_ROTATE_180 -> turn.setRotate(180f)

        ExifInterface.ORIENTATION_FLIP_VERTICAL -> turn.setScale(1f, -1f)

        ExifInterface.ORIENTATION_TRANSPOSE -> {
            turn.setRotate(90f)
            turn.postScale(-1f, 1f)
        }

        ExifInterface.ORIENTATION_ROTATE_90 -> turn.setRotate(90f)

        ExifInterface.ORIENTATION_TRANSVERSE -> {
            turn.setRotate(270f)
            turn.postScale(-1f, 1f)
        }

        ExifInterface.ORIENTATION_ROTATE_270 -> turn.setRotate(270f)
    }
    return Bitmap.createBitmap(stored, 0, 0, stored.width, stored.height, turn, true)
}

/** The largest power of two that still leaves [longest] pixels. */
private fun sample(width: Int, height: Int, longest: Int): Int {
    var sample = 1
    while (maxOf(width, height) / (sample * 2) >= longest) sample *= 2
    return sample
}
