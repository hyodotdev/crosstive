package io.github.hyodotdev.crosstive.pdf

import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.net.Uri
import android.util.Size
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Pdf module. */
class PdfModule : PdfSpec {
    override suspend fun info(uri: String, password: String?): PdfInfo =
        read(uri, password) { info(it.pageCount, it.size(0)) }

    override suspend fun text(uri: String, page: UInt, password: String?): String =
        read(uri, password) { it.text(it.index(page)) ?: throw PdfError.Unavailable() }

    override suspend fun render(uri: String, page: UInt, options: PdfRenderOptions?): PdfImage =
        read(uri, options?.password) { file ->
            val index = file.index(page)
            val size = file.size(index)
            val longest = maxOf(size.width, size.height)
            if (longest <= 0) throw PdfError.Unreadable()
            val scale = (options?.maxSize ?: 2048u).coerceIn(1u, 16_384u).toFloat() / longest
            val bitmap = Bitmap.createBitmap(
                (size.width * scale).roundToInt().coerceAtLeast(1),
                (size.height * scale).roundToInt().coerceAtLeast(1),
                Bitmap.Config.ARGB_8888
            )
            bitmap.eraseColor(Color.WHITE)
            file.render(index, bitmap, Matrix().apply { setScale(scale, scale) })
            save(bitmap)
        }

    private suspend fun <T> read(uri: String, password: String?, read: (PdfFile) -> T): T =
        withContext(Dispatchers.IO) { PdfFile.open(uri, password).use(read) }

    private fun PdfFile.index(page: UInt): Int = if (page <
        pageCount.toUInt()
    ) {
        page.toInt()
    } else {
        throw PdfError.InvalidInput("There is no page $page.")
    }

    private fun save(bitmap: Bitmap): PdfImage {
        val directory = File(Crosstive.applicationContext.cacheDir, "crosstive-pdf")
        val file = File(directory, "${UUID.randomUUID()}.png")
        try {
            directory.mkdirs()
            // It tells of a full disk only with its answer.
            val written = file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
            if (!written) throw IOException("The picture could not be written.")
        } catch (error: IOException) {
            file.delete()
            throw PdfError.Failed(error.toString())
        }
        return PdfImage(Uri.fromFile(file).toString(), bitmap.width.toUInt(), bitmap.height.toUInt())
    }
}

internal fun info(pages: Int, first: Size) =
    PdfInfo(pages.toUInt(), first.width.toDouble(), first.height.toDouble(), title = null, author = null)
