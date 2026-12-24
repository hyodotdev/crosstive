package io.github.hyodotdev.crosstive.images

import android.net.Uri
import com.bumptech.glide.load.engine.cache.DiskCache
import com.bumptech.glide.request.FutureTarget
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.util.concurrent.ExecutionException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext

/** Loads pictures ahead of time and manages the cache, with Glide. */
class ImagesModule : ImagesSpec {
    private val context get() = Crosstive.applicationContext

    /** `fetch` holds its thread while it waits, and other modules need some too. */
    private val few = Dispatchers.IO.limitedParallelism(4)

    override suspend fun prefetch(sources: List<String>, options: PrefetchOptions): Boolean = coroutineScope {
        sources
            .map { source -> async(few) { fetch(source, options) } }
            .awaitAll()
            .all { it }
    }

    /**
     * Keeps the bytes of a remote picture on disk; anything else is decoded at its own size into
     * memory, where a view of any size finds it.
     */
    private fun fetch(source: String, options: PrefetchOptions): Boolean {
        val model = Pictures.model(context, source, options.headers) ?: return false
        val policy = options.cachePolicy ?: CachePolicy.DISK
        val requests = Pictures.requests
        val decodes = policy != CachePolicy.DISK || model !is Remote
        val future: FutureTarget<*> =
            if (decodes) {
                Pictures.fullSize(model, source).skipMemoryCache(policy == CachePolicy.NONE).submit()
            } else {
                requests.downloadOnly().load(model).submit()
            }
        return try {
            future.get()
            if (decodes && policy != CachePolicy.NONE) Pictures.keepFullSize(model)
            true
        } catch (_: ExecutionException) {
            false
        } finally {
            // A decoded picture goes to the memory cache once nothing holds it.
            requests.clear(future)
        }
    }

    override suspend fun cachePath(source: String): String? = withContext(Dispatchers.IO) {
        val model = Pictures.model(context, source, null) as? Remote ?: return@withContext null
        val file = Pictures.cachedFile(model)
        try {
            Uri.fromFile(file.get()).toString()
        } catch (_: ExecutionException) {
            null
        } finally {
            Pictures.requests.clear(file)
        }
    }

    override suspend fun diskCacheSize(): Double = withContext(Dispatchers.IO) {
        File(context.cacheDir, DiskCache.Factory.DEFAULT_DISK_CACHE_DIR)
            .walkTopDown()
            .filter { it.isFile }
            .sumOf { it.length() }
            .toDouble()
    }

    override suspend fun clearMemoryCache() = withContext(Dispatchers.Main) {
        Pictures.cache.clearMemory()
        Pictures.clearMemory()
    }

    override suspend fun clearDiskCache() = withContext(Dispatchers.IO) { Pictures.cache.clearDiskCache() }
}
