package io.github.hyodotdev.crosstive.print

import android.content.pm.PackageManager
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintJobInfo
import android.print.PrintManager
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Print module. */
class PrintModule : PrintSpec {
    private val context get() = Crosstive.applicationContext

    /** Held while the print screen is open. */
    private val open = Mutex()

    /** One PDF is made at a time, since each needs memory for a page's picture. */
    private val drawing = Mutex()

    override suspend fun html(html: String, options: PrintOptions): Boolean? = whileOpen {
        withContext(Dispatchers.Main) {
            val page = WebPage(context)
            try {
                page.load(html)
                show(page.view.createPrintDocumentAdapter(name(options.name)), options)
            } finally {
                page.close()
            }
        }
    }

    override suspend fun file(uri: String, options: PrintOptions): Boolean? {
        val file = Uri.parse(uri).takeIf { it.scheme == "file" }?.path?.let(::File)
            ?.takeIf { it.isFile && it.canRead() }
            ?: throw PrintError.Unreadable()
        val adapter = withContext(Dispatchers.IO) {
            val pages = pageCount(file)
            when {
                pages != null -> PdfAdapter(file, name(options.name), pages)
                isPicture(file) -> PictureAdapter(context, file, name(options.name))
                else -> throw PrintError.Unreadable()
            }
        }
        return whileOpen { show(adapter, options) }
    }

    override suspend fun pdf(html: String, options: PdfOptions): PdfFile {
        val paper = Paper(options.width ?: 595.0, options.height ?: 842.0, options.margin ?: 36.0)
        if (!paper.isValid) throw PrintError.InvalidInput("The margins leave no room on the page.")
        // A directory of its own, so a name can repeat.
        val directory = File(context.cacheDir, "crosstive-print/${UUID.randomUUID()}")
        val file = directory.resolve("${fileName(name(options.name))}.pdf")
        try {
            drawing.withLock { HtmlPdf(context, paper).write(html, file) }
            val pages = withContext(Dispatchers.IO) { pageCount(file) }
                ?: throw PrintError.Failed("Android cannot read the PDF that was made.")
            return PdfFile(Uri.fromFile(file).toString(), pages.toUInt())
        } catch (error: Exception) {
            directory.deleteRecursively()
            throw if (error is IOException) PrintError.Failed(error.toString()) else error
        }
    }

    private suspend fun <T> whileOpen(work: suspend () -> T): T {
        if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_PRINTING)) {
            throw PrintError.Unavailable()
        }
        if (!open.tryLock()) throw PrintError.Busy()
        return try {
            if (Crosstive.currentActivity == null) throw PrintError.Busy()
            work()
        } finally {
            open.unlock()
        }
    }

    /** The name the app gives, or the app's own. */
    private fun name(wanted: String?): String = wanted?.trim()?.takeIf { it.isNotEmpty() }
        ?: context.applicationInfo.loadLabel(context.packageManager).toString()

    /** [name] without what a file system refuses. */
    private fun fileName(name: String): String {
        var file = name.replace(Regex("[/\\\\:*?\"<>|\\p{Cntrl}]"), "-")
        // A file name has at most 255 bytes.
        while (file.toByteArray().size > 200) file = file.dropLast(if (file.last().isLowSurrogate()) 2 else 1)
        return file
    }

    /** How many pages a PDF has, or `null` when [file] is not one Android can read. */
    private fun pageCount(file: File): Int? = try {
        ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY).use { descriptor ->
            PdfRenderer(descriptor).use { it.pageCount }
        }
    } catch (_: IOException) {
        null
    } catch (_: SecurityException) {
        // It needs a password.
        null
    }

    /** Reads the whole picture, as a small one: a file that ends early is not one. */
    private fun isPicture(file: File): Boolean = try {
        readPicture(file, 64).recycle()
        true
    } catch (_: IOException) {
        false
    }

    /** Opens the print screen and returns whether the user printed or saved the document. */
    private suspend fun show(document: PrintDocumentAdapter, options: PrintOptions): Boolean =
        withContext(Dispatchers.Main) {
            val activity = Crosstive.currentActivity as? ComponentActivity ?: throw PrintError.Busy()
            val manager = activity.getSystemService(PrintManager::class.java)
                ?: throw PrintError.Unavailable()
            // The system chooses the paper of the user's country; only the side it lies on is set.
            val size = if (options.landscape == true) {
                PrintAttributes.MediaSize.UNKNOWN_LANDSCAPE
            } else {
                PrintAttributes.MediaSize.UNKNOWN_PORTRAIT
            }
            val closed = CompletableDeferred<Unit>()
            // The system drops the document with the activity and may not call it again.
            val destroyed = LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_DESTROY) closed.complete(Unit)
            }
            activity.lifecycle.addObserver(destroyed)
            try {
                val job = manager.print(
                    name(options.name),
                    WatchedAdapter(document) { closed.complete(Unit) },
                    PrintAttributes.Builder().setMediaSize(size).build()
                ) ?: throw PrintError.Failed("Android did not open its print screen.")
                closed.await()
                // The job learns what the user chose a moment after the screen closed.
                var waited = 0
                while (job.info.state == PrintJobInfo.STATE_CREATED && waited++ < 20) delay(100)
                if (job.isFailed) throw PrintError.Failed("The printer reported a failure.")
                job.info.state != PrintJobInfo.STATE_CREATED && !job.isCancelled
            } finally {
                activity.lifecycle.removeObserver(destroyed)
            }
        }
}
