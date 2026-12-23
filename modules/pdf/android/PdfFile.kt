package io.github.hyodotdev.crosstive.pdf

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.graphics.Matrix
import android.graphics.RectF
import android.graphics.pdf.LoadParams
import android.graphics.pdf.PdfRenderer
import android.graphics.pdf.PdfRendererPreV
import android.graphics.pdf.RenderParams
import android.graphics.pdf.content.PdfPageGotoLinkContent
import android.graphics.pdf.content.PdfPageLinkContent
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.ext.SdkExtensions
import android.util.Size
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.URL

/** Where a tap on a page leads, in the page's points. */
internal class PageLink(val areas: List<RectF>, val url: String?, val page: Int?)

/**
 * An open PDF file. Android 15 added text, links, and passwords, and system updates brought them to
 * Android 12 and later. A renderer has one page open at a time, so every call takes turns.
 */
internal abstract class PdfFile(private val renderer: AutoCloseable) : AutoCloseable {
    abstract val pageCount: Int
    private var isClosed = false

    protected abstract fun readSize(page: Int): Size

    protected abstract fun draw(page: Int, bitmap: Bitmap, matrix: Matrix)

    /** The text of a page; `null` when this Android cannot read it. */
    protected abstract fun readText(page: Int): String?

    protected abstract fun readLinks(page: Int): List<PageLink>

    fun size(page: Int): Size = open { readSize(page) } ?: Size(0, 0)

    fun render(page: Int, bitmap: Bitmap, matrix: Matrix) = open { draw(page, bitmap, matrix) } != null

    fun text(page: Int): String? = open { readText(page) }

    fun links(page: Int): List<PageLink> = open { readLinks(page) }.orEmpty()

    /** `null` once the file is closed. */
    @Synchronized
    private fun <T> open(read: () -> T): T? = if (isClosed) null else read()

    @Synchronized
    override fun close() {
        if (!isClosed) renderer.close()
        isClosed = true
    }

    companion object {
        /** Opens a file from wherever it is, or throws a [PdfError]. It blocks. */
        fun open(uri: String, password: String?): PdfFile {
            val descriptor = try {
                descriptor(Uri.parse(uri))
            } catch (_: IOException) {
                throw PdfError.NotFound()
            } catch (_: SecurityException) {
                throw PdfError.NotFound()
            }
            try {
                val opened = make(descriptor, password)
                if (opened.pageCount > 0) return opened
                opened.close()
                throw PdfError.Unreadable()
            } catch (_: SecurityException) {
                descriptor.close()
                throw if (readsPasswords) PdfError.WrongPassword() else PdfError.Unavailable()
            } catch (_: IOException) {
                descriptor.close()
                throw PdfError.Unreadable()
            }
        }

        private fun descriptor(uri: Uri): ParcelFileDescriptor = when (uri.scheme?.lowercase()) {
            "file" -> read(File(uri.path.orEmpty()))

            "https", "http" -> copy { file -> download(URL(uri.toString()), file) }

            "content", "android.resource" -> copy { file -> write(resolver.openInputStream(uri), file) }

            // What a release build calls a file bundled with the app.
            null -> copy { file -> write(resolver.openInputStream(bundled(uri.toString())), file) }

            else -> throw FileNotFoundException()
        }

        private val resolver get() = Crosstive.applicationContext.contentResolver

        private fun bundled(name: String): Uri =
            Uri.parse("android.resource://${Crosstive.applicationContext.packageName}/raw/$name")

        /** The renderer needs a file it can jump around in. */
        private fun copy(write: (File) -> Unit): ParcelFileDescriptor {
            val file = File.createTempFile("crosstive-pdf", null, Crosstive.applicationContext.cacheDir)
            try {
                write(file)
                return read(file)
            } finally {
                // What is open stays readable.
                file.delete()
            }
        }

        private fun write(from: InputStream?, file: File) {
            if (from == null) throw FileNotFoundException()
            from.use { file.outputStream().use(it::copyTo) }
        }

        private fun read(file: File) = ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)

        private fun download(url: URL, file: File) {
            val connection = url.openConnection() as HttpURLConnection
            connection.connectTimeout = 30_000
            connection.readTimeout = 30_000
            try {
                // It throws for a page that is not there.
                write(connection.inputStream, file)
            } finally {
                connection.disconnect()
            }
        }

        private val hasUpdate =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                SdkExtensions.getExtensionVersion(Build.VERSION_CODES.S) >= 13

        private val readsPasswords =
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM || hasUpdate

        // Lint does not follow the extension version through a property.
        @SuppressLint("NewApi")
        private fun make(descriptor: ParcelFileDescriptor, password: String?): PdfFile {
            if (!readsPasswords) return BasicFile(PdfRenderer(descriptor))
            val params = LoadParams.Builder().apply { password?.let(::setPassword) }.build()
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) {
                FullFile(PdfRenderer(descriptor, params))
            } else {
                UpdatedFile(PdfRendererPreV(descriptor, params))
            }
        }
    }
}

/** Android without the update: pages only. */
private open class BasicFile(protected val renderer: PdfRenderer) : PdfFile(renderer) {
    override val pageCount get() = renderer.pageCount

    override fun readSize(page: Int) = renderer.openPage(page).use { Size(it.width, it.height) }

    override fun draw(page: Int, bitmap: Bitmap, matrix: Matrix) = renderer.openPage(page).use {
        it.render(bitmap, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
    }

    override fun readText(page: Int): String? = null

    override fun readLinks(page: Int): List<PageLink> = emptyList()
}

/** Android 15 and later. */
@SuppressLint("NewApi")
private class FullFile(renderer: PdfRenderer) : BasicFile(renderer) {
    override fun readText(page: Int) = renderer.openPage(page).use { open ->
        open.textContents.joinToString("\n") { it.text }
    }

    override fun readLinks(page: Int) = renderer.openPage(page).use { links(it.linkContents, it.gotoLinks) }
}

/** Android 12 to 14 with the system update. */
@SuppressLint("NewApi")
private class UpdatedFile(private val renderer: PdfRendererPreV) : PdfFile(renderer) {
    override val pageCount get() = renderer.pageCount

    override fun readSize(page: Int) = renderer.openPage(page).use { Size(it.width, it.height) }

    override fun draw(page: Int, bitmap: Bitmap, matrix: Matrix) = renderer.openPage(page).use {
        it.render(bitmap, null, matrix, RenderParams.Builder(RenderParams.RENDER_MODE_FOR_DISPLAY).build())
    }

    override fun readText(page: Int) = renderer.openPage(page).use { open ->
        open.textContents.joinToString("\n") { it.text }
    }

    override fun readLinks(page: Int) = renderer.openPage(page).use { links(it.linkContents, it.gotoLinks) }
}

@SuppressLint("NewApi")
private fun links(web: List<PdfPageLinkContent>, pages: List<PdfPageGotoLinkContent>): List<PageLink> =
    web.map { PageLink(it.bounds, it.uri.toString(), null) } +
        pages.map { PageLink(it.bounds, null, it.destination.pageNumber) }
