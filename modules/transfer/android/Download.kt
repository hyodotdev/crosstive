package io.github.hyodotdev.crosstive.transfer

import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.UUID
import okhttp3.Request
import okhttp3.Response

/**
 * Writes an answer to a file in [parts], which then replaces [destination].
 * With [kept], goes on from there and leaves there what arrives.
 */
internal class Download(private val destination: File, private val parts: File, private val kept: Kept?) {
    /** What is kept when the request asks only for the rest. */
    private var state: Kept.State? = null

    /** Finds out about a file it cannot write before anything is downloaded. */
    fun check() {
        val directory = destination.parentFile
        val problem = when {
            directory?.isDirectory != true -> "There is no directory $directory."
            !directory.canWrite() -> "The app cannot write to $directory."
            destination.isDirectory -> "$destination is a directory."
            else -> return
        }
        throw TransferError.FileUnwritable(problem)
    }

    /** Makes [request] ask only for the rest, when a part is there. */
    fun asking(request: Request): Request {
        if (kept == null) return request
        state = writing { kept.state() }
        // A part of a compressed file could not go on.
        val asking = request.newBuilder().header("Accept-Encoding", "identity")
        state?.let {
            asking.header("Range", "bytes=${it.size}-")
            // Another version of the file comes whole.
            asking.header("If-Range", it.version)
        }
        return asking.build()
    }

    /** Whether the server did not send the rest it was asked for. What was kept is gone then. */
    fun startsAgain(response: Response, exchange: Exchange): Boolean {
        val state = state ?: return false
        if (response.code !in setOf(206, 412, 416) || response.wholeSize(state) != null) return false
        exchange.unlessCancelled { kept?.remove() }
        return true
    }

    /** Returns the size of the file. */
    fun receive(response: Response, exchange: Exchange): Long {
        if (!response.isSuccessful) throw TransferError.HttpStatus(response.code.toUInt())
        val rest = state?.takeIf { response.code == 206 }
        val version = response.version().takeIf { response.code == 200 && !response.isEncoded() }
        val temporary = File(parts, UUID.randomUUID().toString())
        val part = if (kept != null && (rest != null || version != null)) kept.part else temporary
        try {
            if (rest == null) {
                writing {
                    exchange.unlessCancelled { if (version != null) kept?.begin(version) else kept?.remove() }
                }
            }
            val size = write(response, part, rest, exchange)
            writing { move(part, exchange) }
            exchange.reportAll(size)
            return size
        } finally {
            temporary.delete()
        }
    }

    private fun write(response: Response, part: File, rest: Kept.State?, exchange: Exchange): Long {
        val body = response.body ?: return 0
        // OkHttp gives none for an answer it decompresses.
        val total = rest?.let(response::wholeSize) ?: body.contentLength().takeIf { it >= 0 }
        val input = body.byteStream()
        val output = writing {
            parts.mkdirs()
            // It empties the part, which another download has after `cancel`.
            exchange.unlessCancelled { FileOutputStream(part, rest != null) }
        }
        var size = rest?.size ?: 0
        output.use {
            val buffer = ByteArray(BUFFER_SIZE)
            while (true) {
                val count = input.read(buffer)
                if (count < 0) break
                // After `cancel` another download may go on with the part.
                writing { exchange.unlessCancelled { output.write(buffer, 0, count) } }
                size += count
                // `receive` tells the end, once the file is in its place.
                if (size != total) exchange.progress(size, total)
            }
        }
        return size
    }

    private fun move(part: File, exchange: Exchange) {
        if (exchange.place { replace(part) }) return
        // Another volume, such as shared storage: copy next to it, then replace it.
        val near = File(destination.parentFile, ".${UUID.randomUUID()}")
        try {
            part.inputStream().use { input ->
                near.outputStream().use { output ->
                    val buffer = ByteArray(BUFFER_SIZE)
                    while (!exchange.isCancelled) {
                        val count = input.read(buffer)
                        if (count < 0) break
                        output.write(buffer, 0, count)
                    }
                }
            }
            if (!exchange.place { replace(near) }) {
                throw IOException("Android did not replace $destination.")
            }
        } finally {
            near.delete()
        }
    }

    private fun replace(file: File): Boolean = file.renameTo(destination).also { if (it) kept?.remove() }

    private inline fun <T> writing(work: () -> T): T = try {
        work()
    } catch (error: IOException) {
        throw TransferError.FileUnwritable(error.message ?: "Android gave no reason.")
    }
}

internal const val BUFFER_SIZE = 64 * 1024
