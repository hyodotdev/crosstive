package io.github.hyodotdev.crosstive.videoplayer

import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceException
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource.HttpDataSourceException
import androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException
import androidx.media3.datasource.HttpUtil
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.ProtocolException
import java.net.URL
import java.util.TreeMap
import kotlin.math.min

/**
 * Reads a video with the app's `Authorization` or `Cookie`, which stay with the origin of the URL
 * asked for. Media3's own source sends every header wherever a redirect leads.
 */
@OptIn(UnstableApi::class)
internal class HeaderSource(private val headers: Map<String, String>) : BaseDataSource(true) {
    /** Media3's own source, unless [headers] hold something to keep with its origin. */
    class Factory : DataSource.Factory {
        private val plain = DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true)

        @Volatile
        var headers: Map<String, String> = emptyMap()
            set(value) {
                field = value
                plain.setDefaultRequestProperties(value)
            }

        override fun createDataSource(): DataSource {
            val headers = headers
            val holdsCredentials = headers.keys.any { isCredential(it) }
            return if (holdsCredentials) HeaderSource(headers) else plain.createDataSource()
        }
    }

    private var spec: DataSpec? = null
    private var connection: HttpURLConnection? = null
    private var stream: InputStream? = null
    private var left = UNKNOWN
    private var started = false

    override fun open(dataSpec: DataSpec): Long {
        spec = dataSpec
        transferInitializing(dataSpec)
        try {
            val connection = connect(dataSpec)
            val code = connection.responseCode
            val range = connection.getHeaderField("Content-Range")
            if (code == PAST_THE_END && dataSpec.position == HttpUtil.getDocumentSize(range)) {
                left = 0
            } else {
                if (code !in 200..299) throw refused(connection, dataSpec)
                // A server that ignores the range sends the file from its start.
                val skipped = if (code == HttpURLConnection.HTTP_OK) dataSpec.position else 0L
                val length = HttpUtil.getContentLength(connection.getHeaderField("Content-Length"), range)
                left = when {
                    dataSpec.length != UNKNOWN -> dataSpec.length
                    length != UNKNOWN -> length - skipped
                    else -> UNKNOWN
                }
                stream = connection.inputStream.also { skip(it, skipped) }
            }
        } catch (error: HttpDataSourceException) {
            throw error
        } catch (error: IOException) {
            throw failure(error, dataSpec, HttpDataSourceException.TYPE_OPEN)
        }
        started = true
        transferStarted(dataSpec)
        return if (dataSpec.length != UNKNOWN) dataSpec.length else left
    }

    /** Follows redirects itself, to choose the headers of each request. */
    private fun connect(dataSpec: DataSpec): HttpURLConnection {
        val asked = URL(dataSpec.uri.toString())
        var url = asked
        repeat(MOST_REQUESTS) {
            val next = url.openConnection() as? HttpURLConnection
                ?: throw ProtocolException("Cannot follow a redirect to ${url.protocol}.")
            connection = next
            next.connectTimeout = DefaultHttpDataSource.DEFAULT_CONNECT_TIMEOUT_MILLIS
            next.readTimeout = DefaultHttpDataSource.DEFAULT_READ_TIMEOUT_MILLIS
            next.instanceFollowRedirects = false
            val isHome = origin(url) == origin(asked)
            for ((name, value) in headers + dataSpec.httpRequestHeaders) {
                if (isHome || !isCredential(name)) next.setRequestProperty(name, value)
            }
            HttpUtil.buildRangeRequestHeader(dataSpec.position, dataSpec.length)
                ?.let { next.setRequestProperty("Range", it) }
            // The length and the range count the bytes of the file, not of a compressed copy.
            next.setRequestProperty("Accept-Encoding", "identity")
            val location = next.getHeaderField("Location")
            if (next.responseCode !in REDIRECTS || location == null) return next
            next.disconnect()
            url = URL(url, location)
        }
        throw ProtocolException("Too many redirects from $asked")
    }

    private fun refused(connection: HttpURLConnection, dataSpec: DataSpec) = InvalidResponseCodeException(
        connection.responseCode,
        connection.responseMessage,
        // Media3 looks for this cause when it reads past the end.
        if (connection.responseCode == PAST_THE_END) pastTheEnd() else null,
        getResponseHeaders(),
        dataSpec,
        ByteArray(0)
    )

    private fun failure(error: IOException, dataSpec: DataSpec, type: Int) =
        HttpDataSourceException.createForIOException(error, dataSpec, type)

    private fun pastTheEnd() = DataSourceException(PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE)

    private fun skip(stream: InputStream, count: Long) {
        val dropped = ByteArray(8192)
        var rest = count
        while (rest > 0) {
            val read = stream.read(dropped, 0, min(rest, dropped.size.toLong()).toInt())
            if (read < 0) throw pastTheEnd()
            rest -= read
        }
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        val most = if (left == UNKNOWN) length else min(left, length.toLong()).toInt()
        if (most == 0) return C.RESULT_END_OF_INPUT
        val read = try {
            stream?.read(buffer, offset, most) ?: -1
        } catch (error: IOException) {
            throw failure(error, checkNotNull(spec), HttpDataSourceException.TYPE_READ)
        }
        if (read < 0) return C.RESULT_END_OF_INPUT
        if (left != UNKNOWN) left -= read
        bytesTransferred(read)
        return read
    }

    /** Where the redirects led: the addresses in a playlist are relative to it. */
    override fun getUri(): Uri? = connection?.let { Uri.parse(it.url.toString()) }

    override fun getResponseHeaders(): Map<String, List<String>> {
        val named = TreeMap<String, List<String>>(String.CASE_INSENSITIVE_ORDER)
        for ((name: String?, values) in connection?.headerFields.orEmpty()) {
            // The status line has no name.
            if (name != null) named[name] = values
        }
        return named
    }

    override fun close() {
        try {
            stream?.close()
        } catch (_: IOException) {
            // Nothing more is read from it.
        } finally {
            connection?.disconnect()
            connection = null
            stream = null
            if (started) {
                started = false
                transferEnded()
            }
        }
    }

    private companion object {
        const val UNKNOWN = C.LENGTH_UNSET.toLong()
        const val MOST_REQUESTS = 20
        const val PAST_THE_END = 416
        val REDIRECTS = setOf(300, 301, 302, 303, 307, 308)

        fun isCredential(name: String) = name.lowercase() in setOf("authorization", "cookie")

        fun origin(url: URL) =
            Triple(url.protocol, url.host.lowercase(), if (url.port == -1) url.defaultPort else url.port)
    }
}
