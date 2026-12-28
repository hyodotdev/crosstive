package io.github.hyodotdev.crosstive.images

import android.content.ComponentCallbacks2
import android.content.Context
import android.content.res.Configuration
import android.graphics.BitmapFactory
import android.graphics.drawable.Drawable
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Base64
import android.util.LruCache
import android.util.Size
import androidx.exifinterface.media.ExifInterface
import com.bumptech.glide.Glide
import com.bumptech.glide.Priority
import com.bumptech.glide.RequestBuilder
import com.bumptech.glide.RequestManager
import com.bumptech.glide.load.DataSource
import com.bumptech.glide.load.Options
import com.bumptech.glide.load.data.DataFetcher
import com.bumptech.glide.load.engine.DiskCacheStrategy
import com.bumptech.glide.load.model.ModelLoader
import com.bumptech.glide.load.model.ModelLoaderFactory
import com.bumptech.glide.load.model.MultiModelLoaderFactory
import com.bumptech.glide.load.resource.bitmap.DownsampleStrategy
import com.bumptech.glide.request.FutureTarget
import com.bumptech.glide.request.target.Target
import com.bumptech.glide.signature.ObjectKey
import com.facebook.react.modules.network.CookieJarContainer
import com.facebook.react.modules.network.ForwardingCookieHandler
import com.facebook.react.modules.network.OkHttpClientProvider
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt
import okhttp3.Call
import okhttp3.Headers.Companion.toHeaders
import okhttp3.Interceptor
import okhttp3.JavaNetCookieJar
import okhttp3.Request
import okhttp3.Response

/** A picture fetched over HTTP. Two are the same picture when their URLs match. */
internal class Remote(val url: String, val headers: Map<String, String>) {
    override fun equals(other: Any?) = other is Remote && other.url == url

    override fun hashCode() = url.hashCode()

    override fun toString() = url
}

/** Turns a `source` into what Glide loads, and keeps what the module shares between views. */
internal object Pictures {
    private val main = Handler(Looper.getMainLooper())
    private val listeners = ConcurrentHashMap<String, CopyOnWriteArraySet<(Long, Long) -> Unit>>()

    /** The picture's own pixel size, upright, by source. */
    val sizes = LruCache<String, Size>(512)

    /** Models whose full-size picture `prefetch` or a full-size view put in Glide's memory. */
    private val fullSizes = LruCache<Any, Unit>(32)

    /** Adds the HTTP loader once, so the app's own Glide setup stays as it is. */
    private val glide: Glide by lazy {
        Crosstive.applicationContext.registerComponentCallbacks(Trim)
        Glide.get(Crosstive.applicationContext).also {
            it.registry.prepend(Remote::class.java, InputStream::class.java, RemoteLoader.Factory)
        }
    }

    /** Forgets the full-size pictures once Glide starts trimming its memory, at `UI_HIDDEN`. */
    private object Trim : ComponentCallbacks2 {
        override fun onTrimMemory(level: Int) {
            if (level >= ComponentCallbacks2.TRIM_MEMORY_UI_HIDDEN) fullSizes.evictAll()
        }

        override fun onConfigurationChanged(newConfig: Configuration) = Unit

        @Deprecated("The system calls onTrimMemory instead.")
        override fun onLowMemory() = fullSizes.evictAll()
    }

    /** Glide's requests for the whole app; a view clears its own when it leaves the screen. */
    val requests: RequestManager
        get() {
            glide
            return Glide.with(Crosstive.applicationContext)
        }

    val cache: Glide
        get() = glide

    /** What Glide loads for `source`, or `null` when it is not a picture's address. */
    fun model(context: Context, source: String, headers: Map<String, String>?): Any? {
        val scheme = source.substringBefore(':', "").lowercase()
        return when {
            scheme == "http" || scheme == "https" -> Remote(source, headers.orEmpty())

            scheme == "data" -> source.takeIf { it.startsWith("data:image", ignoreCase = true) }

            scheme.isNotEmpty() -> Uri.parse(source)

            source.startsWith("/") -> Uri.fromFile(File(source))

            // A release build names an app picture by its drawable, as React Native does.
            else ->
                context.resources
                    .getIdentifier(
                        source.substringBeforeLast('.').lowercase().replace('-', '_'),
                        "drawable",
                        context.packageName
                    ).takeIf { it != 0 }
        }
    }

    /** The picture's own size, read from its header off the main thread, and turned upright. */
    fun ownSize(context: Context, model: Any): Size? {
        val bytes: () -> InputStream? =
            when (model) {
                is Remote ->

                    fun(): InputStream? {
                        val file = cachedFile(model)
                        return try {
                            file.get().inputStream()
                        } catch (_: Exception) {
                            null
                        } finally {
                            requests.clear(file)
                        }
                    }

                is String ->

                    fun() = decodeData(model)?.inputStream()

                is Uri ->

                    fun() = context.contentResolver.openInputStream(model)

                is Int ->

                    fun() = context.resources.openRawResource(model)

                else -> return null
            }
        return try {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            bytes()?.use { BitmapFactory.decodeStream(it, null, bounds) } ?: return null
            if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
            val turned = bytes()?.use { ExifInterface(it).rotationDegrees % 180 != 0 } ?: false
            if (turned) {
                Size(bounds.outHeight, bounds.outWidth)
            } else {
                Size(bounds.outWidth, bounds.outHeight)
            }
        } catch (_: IOException) {
            null
        } catch (_: SecurityException) {
            null
        }
    }

    /**
     * `model` decoded at its own size and kept only in memory. Its memory entry is the one a
     * full-size view makes, which serves a view of any size.
     */
    fun fullSize(model: Any, source: String): RequestBuilder<Drawable> = requests
        .load(model)
        .override(Target.SIZE_ORIGINAL)
        .downsample(Downscale(source, covers = false))
        .diskCacheStrategy(DiskCacheStrategy.NONE)

    /** Notes that Glide's memory holds `model` at full size, under the key `fullSize` reads. */
    fun keepFullSize(model: Any) {
        fullSizes.put(model, Unit)
    }

    /** Whether `model` is likely in memory at full size; only then is it worth looking up. */
    fun hasFullSize(model: Any) = fullSizes.get(model) != null

    fun lostFullSize(model: Any) {
        fullSizes.remove(model)
    }

    /** The file Glide keeps `model`'s bytes in; waiting on it fails when there is none. */
    fun cachedFile(model: Remote): FutureTarget<File> = requests
        .downloadOnly()
        .load(model)
        .onlyRetrieveFromCache(true)
        .submit()

    private fun decodeData(uri: String): ByteArray? {
        val comma = uri.indexOf(',')
        if (comma < 0) return null
        val data = uri.substring(comma + 1)
        return if (uri.substring(0, comma).endsWith(";base64", ignoreCase = true)) {
            runCatching { Base64.decode(data, Base64.DEFAULT) }.getOrNull()
        } else {
            Uri.decode(data).toByteArray()
        }
    }

    /** Calls `listener` on the main thread as bytes of `url` arrive, until it is removed. */
    fun listen(url: String, listener: (Long, Long) -> Unit) {
        listeners.compute(url) { _, known -> (known ?: CopyOnWriteArraySet()).apply { add(listener) } }
    }

    fun stopListening(url: String, listener: (Long, Long) -> Unit) {
        listeners.computeIfPresent(url) { _, known ->
            known.remove(listener)
            known.takeIf { it.isNotEmpty() }
        }
    }

    fun progressed(url: String, loaded: Long, total: Long) {
        val waiting = listeners[url] ?: return
        main.post { for (listener in waiting) listener(loaded, total) }
    }

    fun clearMemory() {
        sizes.evictAll()
        fullSizes.evictAll()
        BlurHash.clear()
    }

    /** A color from `#RRGGBB` or `#RRGGBBAA`, or `null`. */
    fun color(value: String?): Int? {
        val hex = value?.removePrefix("#") ?: return null
        val number = hex.toLongOrNull(16) ?: return null
        return when (hex.length) {
            6 -> (0xFF000000 or number).toInt()
            8 -> ((number and 0xFF) shl 24 or (number shr 8)).toInt()
            else -> null
        }
    }
}

/**
 * Decodes no larger than Android can draw, and with `covers` no larger than needed to cover the
 * view. It records the picture's own upright size as Glide reads it, which no other place knows
 * when the bytes are not kept on disk. Equal for one source, so memory cache keys still match.
 */
internal data class Downscale(val source: String, val covers: Boolean) : DownsampleStrategy() {
    override fun getScaleFactor(
        sourceWidth: Int,
        sourceHeight: Int,
        requestedWidth: Int,
        requestedHeight: Int
    ): Float {
        if (sourceWidth <= 0 || sourceHeight <= 0) return 1f
        // For an animated picture Glide asks only this, and only once.
        if (Pictures.sizes.get(source) == null) Pictures.sizes.put(source, Size(sourceWidth, sourceHeight))
        var drawable = sqrt(MOST_PIXELS / (sourceWidth.toFloat() * sourceHeight))
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) {
            drawable = min(drawable, LONGEST_SIDE / max(sourceWidth, sourceHeight))
        }
        if (!covers) return min(1f, drawable)
        val across = requestedWidth.toFloat() / sourceWidth
        return minOf(1f, drawable, max(across, requestedHeight.toFloat() / sourceHeight))
    }

    override fun getSampleSizeRounding(
        sourceWidth: Int,
        sourceHeight: Int,
        requestedWidth: Int,
        requestedHeight: Int
    ): SampleSizeRounding {
        // Glide asks this once for a picture, and for the factor again with the size it samples to.
        Pictures.sizes.put(source, Size(sourceWidth, sourceHeight))
        return SampleSizeRounding.QUALITY
    }

    private companion object {
        /** Android ends an app that draws a bitmap of over 100 MB. */
        const val MOST_PIXELS = 25_000_000f

        /** Before Android 9 a picture longer than the GPU takes is not drawn; every GPU takes this. */
        const val LONGEST_SIDE = 4096f
    }
}

/**
 * Made like the client of `fetch`, so its cookies and the app's interceptors apply. That one waits
 * for a silent server for good.
 */
private val client by lazy {
    val base = OkHttpClientProvider.createClient()
    (base.cookieJar as? CookieJarContainer)?.setCookieJar(JavaNetCookieJar(ForwardingCookieHandler()))
    base
        .newBuilder()
        .connectTimeout(60, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .addNetworkInterceptor(::keepCookiesHome)
        .build()
}

/** On a redirect to another origin OkHttp drops `Authorization` itself, but not the app's `Cookie`. */
private fun keepCookiesHome(chain: Interceptor.Chain): Response {
    val asked = chain.call().request()
    val request = chain.request()
    val (from, to) = asked.url to request.url
    val isHome = from.scheme == to.scheme && from.host == to.host && from.port == to.port
    // A cookie of the app's jar for the new origin has another value, and stays.
    if (isHome || request.header("Cookie") != asked.header("Cookie")) return chain.proceed(request)
    return chain.proceed(request.newBuilder().removeHeader("Cookie").build())
}

/** Fetches a `Remote` picture. */
private class RemoteLoader : ModelLoader<Remote, InputStream> {
    override fun buildLoadData(model: Remote, width: Int, height: Int, options: Options) =
        ModelLoader.LoadData(ObjectKey(model.url), Fetcher(model))

    override fun handles(model: Remote) = true

    object Factory : ModelLoaderFactory<Remote, InputStream> {
        override fun build(factory: MultiModelLoaderFactory): ModelLoader<Remote, InputStream> =
            RemoteLoader()

        override fun teardown() = Unit
    }

    private class Fetcher(private val model: Remote) : DataFetcher<InputStream> {
        @Volatile private var call: Call? = null
        private var stream: InputStream? = null

        override fun loadData(priority: Priority, callback: DataFetcher.DataCallback<in InputStream>) {
            val request =
                Request
                    .Builder()
                    .url(model.url)
                    .headers(model.headers.toHeaders())
                    .build()
            val call = client.newCall(request)
            this.call = call
            try {
                val response = call.execute()
                val body = response.body
                if (!response.isSuccessful || body == null) {
                    response.close()
                    return callback.onLoadFailed(IOException("The server answered ${response.code}"))
                }
                val total = body.contentLength().coerceAtLeast(0)
                stream = Counting(body.byteStream(), model.url, total)
                callback.onDataReady(stream)
            } catch (error: IOException) {
                callback.onLoadFailed(error)
            }
        }

        override fun cleanup() {
            stream?.close()
        }

        override fun cancel() {
            call?.cancel()
        }

        override fun getDataClass() = InputStream::class.java

        override fun getDataSource() = DataSource.REMOTE
    }

    /** Reports bytes read, at most every 50 ms and once at the end. */
    private class Counting(stream: InputStream, private val url: String, private val total: Long) :
        FilterInputStream(stream) {
        private var loaded = 0L
        private var reported = 0L

        override fun read(): Int = super.read().also { if (it >= 0) count(1) else finish() }

        override fun read(buffer: ByteArray, offset: Int, length: Int): Int =
            super.read(buffer, offset, length).also { if (it >= 0) count(it) else finish() }

        private fun count(bytes: Int) {
            loaded += bytes
            val now = SystemClock.uptimeMillis()
            if (now - reported >= 50) {
                reported = now
                Pictures.progressed(url, loaded, total)
            }
        }

        private fun finish() {
            if (reported >= 0) Pictures.progressed(url, loaded, total)
            reported = -1
        }
    }
}
