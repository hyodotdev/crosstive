package io.github.hyodotdev.crosstive.transfer

import android.net.Uri
import com.facebook.react.modules.network.CookieJarContainer
import com.facebook.react.modules.network.ForwardingCookieHandler
import com.facebook.react.modules.network.OkHttpClientProvider
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.withContext
import okhttp3.Dispatcher
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.JavaNetCookieJar
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response

/** The Kotlin implementation of the Transfer module. */
class TransferModule : TransferSpec {
    private val running = ConcurrentHashMap<String, Exchange>()
    private val events = Broadcast<TransferProgress>()

    /** Files that are arriving. What a process that ended left there is of no use. */
    private val parts = File(Crosstive.applicationContext.cacheDir, "crosstive-transfer").apply {
        deleteRecursively()
    }

    /** What downloads with `resume` left to go on from. */
    private val kept = File(Crosstive.applicationContext.cacheDir, "crosstive-transfer-resume")

    // Made like the client of `fetch`, so its cookies and what the app set apply here too.
    // A dispatcher of its own keeps long transfers from delaying `fetch`.
    private val client by lazy {
        val client = OkHttpClientProvider.createClient()
        (client.cookieJar as? CookieJarContainer)
            ?.setCookieJar(JavaNetCookieJar(ForwardingCookieHandler()))
        val threads = Dispatcher().apply { maxRequestsPerHost = maxRequests }
        client.newBuilder().dispatcher(threads).build()
    }

    override suspend fun download(id: String, url: String, to: String, options: DownloadOptions): Downloaded {
        val request = request(url, options.headers).build()
        val path = to.path() ?: throw TransferError.FileUnwritable("$to is not a file:// URI.")
        val kept = if (options.resume == true) Kept(kept, "${request.url}", path) else null
        if (kept != null && request.header("Range") != null) {
            throw TransferError.InvalidInput("`resume` sets the `Range` header itself.")
        }
        return transfer(id, options.timeoutMs, kept) { client ->
            val download = Download(File(path), parts, kept)

            fun save(response: Response): Downloaded {
                val size = download.receive(response, this)
                return Downloaded(to, size.toDouble(), response.code.toUInt(), response.headers.byName())
            }
            val first = withContext(Dispatchers.IO) {
                download.check()
                download.asking(request)
            }
            run(client.newCall(first)) { response ->
                if (download.startsAgain(response, this)) {
                    response.close()
                    again(client.newCall(download.asking(request))).use(::save)
                } else {
                    save(response)
                }
            }
        }
    }

    override suspend fun upload(id: String, uri: String, url: String, options: UploadOptions): UploadAnswer {
        val request = request(url, options.headers)
        if (options.fields != null && options.field == null) {
            throw TransferError.InvalidInput("`fields` needs `field`, the name of the file's field.")
        }
        if (options.mimeType?.isHeaderValue() == false) {
            throw TransferError.InvalidInput("`mimeType` holds a character a header cannot.")
        }
        val method = (options.method ?: UploadMethod.POST).name
        return transfer(id, options.timeoutMs, null) { client ->
            val source = withContext(Dispatchers.IO) { Source.of(uri) }
            val type = options.mimeType ?: source.mimeType
            val form = options.field?.let { field ->
                Form(options.fields.orEmpty(), field, options.fileName ?: source.name, type)
            }
            if (form != null) {
                request.header("Content-Type", form.contentType)
            } else if (options.headers.orEmpty().keys.none { it.equals("Content-Type", true) }) {
                request.header("Content-Type", type)
            }
            request.method(method, UploadBody(source, form, this))
            run(client.newCall(request.build())) { response ->
                val body = response.body?.string().orEmpty()
                UploadAnswer(response.code.toUInt(), response.headers.byName(), body)
            }
        }
    }

    override suspend fun cancel(id: String) {
        stop(id)
        events.delivered()
    }

    private fun stop(id: String) {
        // Gone at once, so the app can use the ID and a kept part again right away.
        val exchange = running[id] ?: return
        exchange.cancel()
        running.remove(id, exchange)
    }

    override fun progressed(): Flow<TransferProgress> = events.flow

    // No one is left to use what the running transfers bring.
    override fun javaScriptStopped() = running.keys.forEach(::stop)

    /**
     * Runs [work] as the transfer [id], with a client that has its timeout.
     * JavaScript has all its progress when this returns.
     */
    private suspend fun <T> transfer(
        id: String,
        timeoutMs: UInt?,
        kept: Kept?,
        work: suspend Exchange.(OkHttpClient) -> T
    ): T {
        val exchange = Exchange(kept) { bytes, total ->
            events.send(TransferProgress(id, bytes.toDouble(), total?.toDouble()))
        }
        synchronized(running) {
            val isKeptUsed = kept != null && running.values.any { it.kept == kept }
            if (isKeptUsed || running.putIfAbsent(id, exchange) != null) throw TransferError.Busy()
        }
        try {
            // OkHttp takes an Int of milliseconds, and `0` for no limit.
            val timeout = (timeoutMs ?: 60_000u).coerceAtMost(Int.MAX_VALUE.toUInt()).toLong()
            val client = client.newBuilder()
                .connectTimeout(timeout, TimeUnit.MILLISECONDS)
                .readTimeout(timeout, TimeUnit.MILLISECONDS)
                .writeTimeout(timeout, TimeUnit.MILLISECONDS)
                .build()
            return exchange.work(client)
        } finally {
            withContext(NonCancellable) { events.delivered() }
            // After `cancel` the ID may belong to another transfer.
            running.remove(id, exchange)
        }
    }

    private fun request(text: String, headers: Map<String, String>?): Request.Builder {
        val url = text.toHttpUrlOrNull()
            ?: throw TransferError.InvalidInput("\"$text\" is not an http:// or https:// URL.")
        val request = Request.Builder().url(url)
        for ((name, value) in headers.orEmpty()) {
            if (!HEADER_NAME.matches(name)) {
                throw TransferError.InvalidInput("\"$name\" is not the name of a header.")
            }
            if (!value.isHeaderValue()) {
                throw TransferError.InvalidInput("The header $name holds a character it cannot.")
            }
            request.header(name, value)
        }
        return request
    }

    private fun String.isHeaderValue() = all { it == '\t' || it in ' '..'~' }

    private fun okhttp3.Headers.byName(): Map<String, String> =
        toMultimap().mapValues { (_, values) -> values.joinToString(", ") }

    private companion object {
        val HEADER_NAME = Regex("[!#$%&'*+.^_`|~0-9A-Za-z-]+")
    }
}

/** The path of a `file://` URI, or `null` for any other text. */
internal fun String.path(): String? = Uri.parse(this).takeIf { it.scheme == "file" }?.path?.ifEmpty { null }
