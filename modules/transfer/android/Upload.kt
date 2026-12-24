package io.github.hyodotdev.crosstive.transfer

import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.FileNotFoundException
import java.io.InputStream
import java.util.UUID
import okhttp3.MediaType
import okhttp3.RequestBody
import okio.BufferedSink

/** A file to send. [size] is `-1` when its provider does not tell. */
internal class Source(val name: String, val mimeType: String, val size: Long, val open: () -> InputStream) {
    companion object {
        /** The file of a `file://` or `content://` URI. */
        fun of(uri: String): Source {
            if (uri.startsWith("content://")) return shared(Uri.parse(uri))
            val file = uri.path()?.let(::File)
            if (file?.isFile != true || !file.canRead()) throw TransferError.FileUnreadable()
            return Source(file.name, mimeType(file.extension), file.length(), file::inputStream)
        }

        private fun shared(uri: Uri): Source {
            val resolver = Crosstive.applicationContext.contentResolver
            try {
                val columns = arrayOf(OpenableColumns.DISPLAY_NAME)
                val name = resolver.query(uri, columns, null, null, null)?.use {
                    if (it.moveToFirst()) it.getString(0) else null
                }
                val size = resolver.openAssetFileDescriptor(uri, "r")?.use { it.length }
                    ?: throw FileNotFoundException("$uri")
                val type = resolver.getType(uri) ?: mimeType(name.orEmpty().substringAfterLast('.', ""))
                return Source(name ?: "file", type, size) {
                    resolver.openInputStream(uri) ?: throw FileNotFoundException("$uri")
                }
            } catch (error: Exception) {
                // A provider throws what it likes, such as SecurityException.
                throw TransferError.FileUnreadable().apply { initCause(error) }
            }
        }

        private fun mimeType(extension: String): String =
            MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension.lowercase())
                ?: "application/octet-stream"
    }
}

/** What surrounds a file in a `multipart/form-data` body. */
internal class Form(fields: Map<String, String>, field: String, fileName: String, mimeType: String) {
    private val boundary = "crosstive-${UUID.randomUUID()}"
    val contentType = "multipart/form-data; boundary=$boundary"
    val start: ByteArray = buildString {
        for ((name, value) in fields.toSortedMap()) {
            append("--$boundary\r\n")
            append("Content-Disposition: form-data; name=\"${name.escaped()}\"\r\n\r\n")
            append("$value\r\n")
        }
        append("--$boundary\r\nContent-Disposition: form-data; name=\"${field.escaped()}\"; ")
        append("filename=\"${fileName.escaped()}\"\r\nContent-Type: $mimeType\r\n\r\n")
    }.toByteArray()
    val end: ByteArray = "\r\n--$boundary--\r\n".toByteArray()

    /** Writes a name the way browsers do. */
    private fun String.escaped() = replace("\r", "%0D").replace("\n", "%0A").replace("\"", "%22")
}

/** Sends [source], alone or in [form], and reports how much is sent. */
internal class UploadBody(
    private val source: Source,
    private val form: Form?,
    private val exchange: Exchange
) : RequestBody() {
    private val total: Long? =
        source.size.takeIf { it >= 0 }?.let { it + (form?.run { start.size + end.size } ?: 0) }

    /** None: the request has the header already. */
    override fun contentType(): MediaType? = null

    override fun contentLength() = total ?: -1

    // Runs again when OkHttp sends the request to another address.
    override fun writeTo(sink: BufferedSink) {
        var sent = 0L

        fun send(bytes: ByteArray, count: Int) {
            sink.write(bytes, 0, count)
            sent += count
            exchange.progress(sent, total)
        }
        reading(source.open).use { input ->
            form?.let { send(it.start, it.start.size) }
            val buffer = ByteArray(BUFFER_SIZE)
            while (true) {
                val count = reading { input.read(buffer) }
                if (count < 0) break
                send(buffer, count)
            }
            form?.let { send(it.end, it.end.size) }
        }
        exchange.reportAll(sent)
    }

    private inline fun <T> reading(work: () -> T): T = try {
        work()
    } catch (error: Exception) {
        // A provider throws what it likes, and OkHttp ends the app for all but an IOException.
        throw UnreadableException(error)
    }
}
