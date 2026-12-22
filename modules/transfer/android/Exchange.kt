package io.github.hyodotdev.crosstive.transfer

import java.io.IOException
import java.io.InterruptedIOException
import kotlinx.coroutines.CompletableDeferred
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Response

/**
 * One transfer, from the preparation of its request to the answer, and its
 * progress. No other transfer may use the part it goes on with, [kept].
 */
internal class Exchange(val kept: Kept?, private val report: (bytes: Long, total: Long?) -> Unit) {
    /** Completed by `cancel` or by the answer, whichever comes first. */
    private val outcome = CompletableDeferred<Result<Any?>>()

    @Volatile private var call: Call? = null
    private var lastProgress = 0L
    private var didReportAll = false
    private var isInPlace = false

    @Volatile var isCancelled = false
        private set

    /** Sends [call] and returns what [receive] makes of the answer. */
    suspend fun <T> run(call: Call, receive: (Response) -> T): T {
        this.call = call
        if (!isCancelled) {
            call.enqueue(object : Callback {
                override fun onResponse(call: Call, response: Response) = end {
                    response.use(receive)
                }

                override fun onFailure(call: Call, e: IOException) = end { throw e }
            })
        }
        @Suppress("UNCHECKED_CAST")
        return outcome.await().getOrThrow() as T
    }

    /** Sends another request in the middle of `receive`. */
    fun again(call: Call): Response {
        unlessCancelled { this.call = call }
        return call.execute()
    }

    /**
     * Ends the transfer, unless its file is in its place. It reports no
     * progress and changes no kept part after this returns.
     */
    @Synchronized
    fun cancel() {
        isCancelled = true
        if (isInPlace) return
        outcome.complete(Result.failure(TransferError.Cancelled()))
        call?.cancel()
    }

    /** Runs [rename], which puts the file in its place, unless `cancel` came before. */
    fun place(rename: () -> Boolean): Boolean = unlessCancelled {
        isInPlace = rename()
        isInPlace
    }

    /** Runs [work], which `cancel` waits for, unless it came before. */
    @Synchronized
    fun <T> unlessCancelled(work: () -> T): T {
        if (isCancelled) throw TransferError.Cancelled()
        return work()
    }

    private fun end(work: () -> Any?) {
        val result = try {
            Result.success(work())
        } catch (error: IOException) {
            Result.failure(failure(error))
        } catch (error: Throwable) {
            // OkHttp would end the app with it, such as when there is too little memory.
            Result.failure(error)
        }
        outcome.complete(result)
    }

    private fun failure(error: IOException): TransferError = when (error) {
        is UnreadableException -> TransferError.FileUnreadable()

        // Also what a socket throws when nothing came in time.
        is InterruptedIOException -> TransferError.TimedOut()

        else -> TransferError.Network(error.message ?: error.javaClass.simpleName)
    }

    /** Reports a part, at most ten times a second. */
    fun progress(bytes: Long, total: Long?) {
        // A redirect may send the whole body again.
        if (didReportAll) return
        if (bytes == total) return reportAll(bytes)
        val now = System.nanoTime()
        if (lastProgress != 0L && now - lastProgress < PROGRESS_INTERVAL) return
        lastProgress = now
        send(bytes, total)
    }

    /** Reports once that the whole transfer is done. */
    fun reportAll(bytes: Long) {
        if (didReportAll) return
        didReportAll = true
        send(bytes, bytes)
    }

    @Synchronized
    private fun send(bytes: Long, total: Long?) {
        if (!isCancelled) report(bytes, total)
    }

    private companion object {
        const val PROGRESS_INTERVAL = 100_000_000L
    }
}

/** The file to upload failed, and not the connection. */
internal class UnreadableException(cause: Exception) : IOException(cause)
