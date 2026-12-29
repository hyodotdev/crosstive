package io.github.hyodotdev.crosstive.clipboard

import android.content.ClipData
import android.content.ClipDescription
import android.content.ClipboardManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.os.Build
import android.os.PersistableBundle
import android.view.inspector.WindowInspector
import android.webkit.MimeTypeMap
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.util.UUID
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** The Kotlin implementation of the Clipboard module, over `ClipboardManager`. */
class ClipboardModule : ClipboardSpec {
    private val context get() = Crosstive.applicationContext

    /** Held while `setImage` or `clear` replaces the picture the provider serves. */
    private val sharing = Mutex()

    override suspend fun text(): String? = reading { clip ->
        val uriList = clip.description.hasMimeType(ClipDescription.MIMETYPE_TEXT_URILIST)
        clip.items().firstNotNullOfOrNull { item ->
            when {
                item.text != null -> item.text.toString()
                item.htmlText != null -> item.coerceToText(context).toString()
                uriList -> item.uri?.toString()
                else -> null
            }?.ifEmpty { null }
        }
    }

    override suspend fun setText(text: String, options: CopyOptions) =
        copy(ClipData.newPlainText(label(), text), options)

    override suspend fun html(): String? = reading { clip ->
        if (!clip.description.hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML)) return@reading null
        clip.items().firstNotNullOfOrNull { it.htmlText?.ifEmpty { null } }
    }

    override suspend fun setHtml(html: String, text: String, options: CopyOptions) =
        copy(ClipData.newHtmlText(label(), text, html), options)

    override suspend fun image(): ClipboardImage? = reading { clip ->
        if (!clip.description.hasMimeType("image/*")) return@reading null
        val resolver = context.contentResolver
        val uris = clip.items().mapNotNull { it.uri }
        val uri = uris.firstOrNull { resolver.getType(it)?.startsWith("image/") == true }
            ?: uris.firstOrNull()
            ?: return@reading null
        val picture = try {
            decode(uri)
        } catch (error: IOException) {
            throw ClipboardError.Failed("The picture on the clipboard could not be read: $error")
        } catch (error: SecurityException) {
            throw ClipboardError.Failed("The app that copied the picture does not let others read it: $error")
        } catch (error: OutOfMemoryError) {
            throw ClipboardError.Failed("The picture on the clipboard is too large to read: $error")
        }
        try {
            val directory = File(context.cacheDir, "crosstive-clipboard").apply { mkdirs() }
            val file = File(directory, "${UUID.randomUUID()}.png")
            val written = file.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
            if (!written) throw IOException("The PNG encoder failed.")
            ClipboardImage(Uri.fromFile(file).toString(), picture.width.toUInt(), picture.height.toUInt())
        } catch (error: IOException) {
            throw ClipboardError.Failed(error.toString())
        } catch (error: OutOfMemoryError) {
            throw ClipboardError.Failed("The picture on the clipboard is too large to write: $error")
        } finally {
            picture.recycle()
        }
    }

    override suspend fun setImage(uri: String, options: CopyOptions) = sharing.withLock {
        val (shared, type) = withContext(Dispatchers.IO) { share(Uri.parse(uri)) }
        val clip = ClipData(ClipDescription(label(), arrayOf(type)), ClipData.Item(shared))
        copy(clip, options)
    }

    override suspend fun contents(): ClipboardContents = withContext(Dispatchers.IO) {
        requireFront()
        contents(manager().primaryClipDescription)
    }

    override suspend fun clear() = sharing.withLock {
        val manager = manager()
        withContext(Dispatchers.IO) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                    manager.clearPrimaryClip()
                } else {
                    // Other apps expect a type on every clip, so this is empty text marked as cleared.
                    val cleared = ClipData.newPlainText("", "")
                    cleared.description.extras = PersistableBundle().apply { putBoolean(CLEARED, true) }
                    manager.setPrimaryClip(cleared)
                }
            } catch (error: RuntimeException) {
                throw ClipboardError.Failed(error.toString())
            }
            sharedPictures(context).listFiles()?.forEach(File::delete)
            Unit
        }
    }

    override fun changed(): Flow<ClipboardContents> = callbackFlow {
        val clipboard = manager()
        // Before Android 10 the system also calls it while the app is in the background.
        val listener = ClipboardManager.OnPrimaryClipChangedListener {
            if (Crosstive.currentActivity != null) trySend(contents(clipboard.primaryClipDescription))
        }
        clipboard.addPrimaryClipChangedListener(listener)
        awaitClose { clipboard.removePrimaryClipChangedListener(listener) }
    }

    /** Before Android 9 the first one of an app can only be made on a thread with a `Looper`. */
    private suspend fun manager() =
        withContext(Dispatchers.Main) { context.getSystemService(ClipboardManager::class.java) }

    /** Reads only the description, which shows the user nothing. */
    private fun contents(description: ClipDescription?): ClipboardContents {
        if (description == null || description.extras?.getBoolean(CLEARED) == true) {
            return ClipboardContents(text = false, html = false, image = false)
        }
        return ClipboardContents(
            text = TEXT_TYPES.any(description::hasMimeType),
            html = description.hasMimeType(ClipDescription.MIMETYPE_TEXT_HTML),
            image = description.hasMimeType("image/*")
        )
    }

    /** Runs [read] on the clip, or returns `null` when the clipboard is empty. */
    private suspend fun <T> reading(read: (ClipData) -> T?): T? = withContext(Dispatchers.IO) {
        requireFront()
        val manager = manager()
        val clip = try {
            manager.primaryClip
        } catch (error: SecurityException) {
            throw ClipboardError.PermissionDenied()
        }
        clip?.let(read)
    }

    /**
     * From Android 10 the system gives the clip only to the app whose window has the focus, and gives
     * others `null`. The focus comes a moment after the app is in front.
     */
    private suspend fun requireFront() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        if (Crosstive.currentActivity == null) throw ClipboardError.PermissionDenied()
        withContext(Dispatchers.Main) {
            withTimeoutOrNull(FOCUS_WAIT_MS) {
                while (WindowInspector.getGlobalWindowViews().none { it.hasWindowFocus() }) delay(16)
                true
            }
        } ?: throw ClipboardError.PermissionDenied()
    }

    private suspend fun copy(clip: ClipData, options: CopyOptions) {
        val manager = manager()
        if (options.sensitive == true) {
            clip.description.extras = PersistableBundle().apply { putBoolean(SENSITIVE, true) }
        }
        try {
            manager.setPrimaryClip(clip)
        } catch (error: RuntimeException) {
            // A clip larger than the system takes, or a write the system refuses.
            throw ClipboardError.Failed(error.toString())
        }
    }

    private fun label(): CharSequence = context.applicationInfo.loadLabel(context.packageManager)

    /** Copies the picture where the provider serves it, and returns its `content://` URI and type. */
    private fun share(source: Uri): Pair<Uri, String> {
        val directory = sharedPictures(context).apply { mkdirs() }
        val copy = File(directory, UUID.randomUUID().toString())
        try {
            open(source).use { input -> copy.outputStream().use(input::copyTo) }
        } catch (error: IOException) {
            copy.delete()
            throw ClipboardError.Unreadable()
        } catch (error: SecurityException) {
            copy.delete()
            throw ClipboardError.Unreadable()
        }
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(copy.path, bounds)
        val type = bounds.outMimeType
        if (type == null || bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            copy.delete()
            throw ClipboardError.Unreadable()
        }
        val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(type) ?: "img"
        val file = File(directory, "${copy.name}.$extension")
        if (!copy.renameTo(file)) {
            copy.delete()
            throw ClipboardError.Failed("The picture could not be kept for the clipboard.")
        }
        // The clipboard holds one picture, so earlier copies are no longer pasted.
        directory.listFiles()?.filter { it != file }?.forEach(File::delete)
        val shared = Uri.Builder().scheme("content").authority(authority(context)).appendPath(file.name)
        return shared.build() to type
    }

    private fun open(uri: Uri): InputStream = when (uri.scheme) {
        "file" -> File(uri.path ?: throw IOException("$uri has no path.")).inputStream()
        "content" -> context.contentResolver.openInputStream(uri) ?: throw IOException("$uri did not open.")
        else -> throw IOException("$uri is not a file:// or content:// URI.")
    }

    /** The picture at [uri], turned upright and within [MAX_SIDE]. */
    private fun decode(uri: Uri): Bitmap {
        val resolver = context.contentResolver
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
                // A software bitmap, because the PNG encoder reads its pixels.
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                val size = info.size
                val fit = MAX_SIDE.toFloat() / maxOf(size.width, size.height, 1)
                if (fit < 1) {
                    decoder.setTargetSize(
                        (size.width * fit).roundToInt().coerceAtLeast(1),
                        (size.height * fit).roundToInt().coerceAtLeast(1)
                    )
                }
            }
        }
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        open(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
        // Before Android 9 only halving bounds memory: a larger picture comes out at half to all of the limit.
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) > MAX_SIDE * sample) sample *= 2
        val sampled = BitmapFactory.Options().apply { inSampleSize = sample }
        val picture = open(uri).use { BitmapFactory.decodeStream(it, null, sampled) }
            ?: throw IOException("The clipboard holds no picture Android can decode.")
        val orientation = open(uri).use { ExifInterface(it) }
            .getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        val turn = Matrix()
        when (orientation) {
            ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> turn.setScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_180 -> turn.setRotate(180f)
            ExifInterface.ORIENTATION_FLIP_VERTICAL -> turn.setScale(1f, -1f)
            ExifInterface.ORIENTATION_TRANSPOSE -> turn.apply { setRotate(90f) }.postScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_90 -> turn.setRotate(90f)
            ExifInterface.ORIENTATION_TRANSVERSE -> turn.apply { setRotate(-90f) }.postScale(-1f, 1f)
            ExifInterface.ORIENTATION_ROTATE_270 -> turn.setRotate(-90f)
        }
        if (turn.isIdentity) return picture
        return Bitmap.createBitmap(picture, 0, 0, picture.width, picture.height, turn, true)
            .also { if (it !== picture) picture.recycle() }
    }

    private fun ClipData.items() = (0 until itemCount).map(::getItemAt)

    private companion object {
        const val FOCUS_WAIT_MS = 1000L

        /** The longest side, in pixels, of a picture `image` returns; a larger one is scaled down. */
        const val MAX_SIDE = 4096

        /** Marks the empty text `clear` leaves below Android 9, which has no call that empties the clipboard. */
        const val CLEARED = "io.github.hyodotdev.crosstive.clipboard.CLEARED"

        val TEXT_TYPES = listOf(
            ClipDescription.MIMETYPE_TEXT_PLAIN,
            ClipDescription.MIMETYPE_TEXT_HTML,
            ClipDescription.MIMETYPE_TEXT_URILIST
        )

        /** `ClipDescription.EXTRA_IS_SENSITIVE` from Android 13, which earlier previews also read. */
        val SENSITIVE =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ClipDescription.EXTRA_IS_SENSITIVE
            } else {
                "android.content.extra.IS_SENSITIVE"
            }
    }
}
