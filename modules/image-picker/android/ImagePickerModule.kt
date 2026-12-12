package io.github.hyodotdev.crosstive.imagepicker

import android.content.res.Configuration
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.webkit.MimeTypeMap
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import com.canhub.cropper.CropImageContract
import com.canhub.cropper.CropImageContractOptions
import com.canhub.cropper.CropImageOptions
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the ImagePicker module. */
class ImagePickerModule : ImagePickerSpec {
    private val context get() = Crosstive.applicationContext

    /** Held while a picker is open. */
    private val open = Mutex()

    override suspend fun pick(media: PickedMedia, limit: UInt): List<Asset> = whileOpen {
        val request = PickVisualMediaRequest.Builder()
            .setMediaType(
                when (media) {
                    PickedMedia.IMAGES -> PickVisualMedia.ImageOnly
                    PickedMedia.VIDEOS -> PickVisualMedia.VideoOnly
                    PickedMedia.IMAGES_AND_VIDEOS -> PickVisualMedia.ImageAndVideo
                }
            )
            .setOrderedSelection(true)
            .build()
        val chosen = when (limit) {
            0u -> show(PickMultipleVisualMedia(), request)
            1u -> listOfNotNull(show(PickVisualMedia(), request))
            else -> show(PickMultipleVisualMedia(limit.toInt()), request).take(limit.toInt())
        }
        reading { chosen.map(::copy) }
    }

    override suspend fun pickCropped(aspect: Aspect): Asset? = whileOpen {
        val chosen = show(PickVisualMedia(), PickVisualMediaRequest(PickVisualMedia.ImageOnly))
            ?: return@whileOpen null
        val cropped = show(CropImageContract(), CropImageContractOptions(chosen, cropping(aspect)))
        // Closing the crop screen reports an error without saying what failed.
        val uri = cropped.uriContent ?: return@whileOpen null
        reading { copy(uri) }
    }

    private fun cropping(aspect: Aspect): CropImageOptions {
        val night = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK ==
            Configuration.UI_MODE_NIGHT_YES
        val background = if (night) Color.BLACK else Color.WHITE
        val content = if (night) Color.WHITE else Color.BLACK
        return CropImageOptions(
            fixAspectRatio = true,
            aspectRatioX = aspect.width.toInt().coerceAtLeast(1),
            aspectRatioY = aspect.height.toInt().coerceAtLeast(1),
            initialCropWindowPaddingRatio = 0f,
            activityBackgroundColor = background,
            toolbarColor = background,
            toolbarTitleColor = content,
            toolbarBackButtonColor = content,
            activityMenuIconColor = content,
            activityMenuTextColor = content
        )
    }

    private suspend fun <T> whileOpen(work: suspend () -> T): T {
        if (!open.tryLock()) throw ImagePickerError.Busy()
        return try {
            work()
        } finally {
            open.unlock()
        }
    }

    /** Opens another app's or library's screen and waits for its result. */
    private suspend fun <I, O> show(contract: ActivityResultContract<I, O>, input: I): O =
        withContext(Dispatchers.Main) {
            val activity = Crosstive.currentActivity as? ComponentActivity ?: throw ImagePickerError.Busy()
            suspendCancellableCoroutine { continuation ->
                lateinit var launcher: ActivityResultLauncher<I>
                launcher =
                    activity.activityResultRegistry.register("crosstive-${UUID.randomUUID()}", contract) {
                        launcher.unregister()
                        continuation.resume(it)
                    }
                launcher.launch(input)
            }
        }

    private suspend fun <T> reading(work: () -> T): T = withContext(Dispatchers.IO) {
        try {
            work()
        } catch (error: IOException) {
            throw ImagePickerError.Failed(error.toString())
        } catch (error: SecurityException) {
            throw ImagePickerError.Failed(error.toString())
        }
    }

    /** Copies the file, because the app may read the original only until it restarts. */
    private fun copy(uri: Uri): Asset {
        val resolver = context.contentResolver
        val type = resolver.getType(uri).orEmpty()
        val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(type) ?: "jpg"
        val directory = File(context.cacheDir, "crosstive-image-picker").apply { mkdirs() }
        val file = File(directory, "${UUID.randomUUID()}.$extension")
        val source = resolver.openInputStream(uri) ?: throw IOException("$uri did not open.")
        source.use { input -> file.outputStream().use(input::copyTo) }
        return if (type.startsWith("video/")) video(file) else image(file)
    }

    private fun image(file: File): Asset {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        // The file stores the size before the photo is turned upright.
        val turned = ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) > 4
        return asset(
            file,
            AssetKind.IMAGE,
            if (turned) bounds.outHeight else bounds.outWidth,
            if (turned) bounds.outWidth else bounds.outHeight
        )
    }

    private fun video(file: File): Asset {
        val metadata = MediaMetadataRetriever()
        try {
            metadata.setDataSource(file.path)

            fun number(key: Int) = metadata.extractMetadata(key)?.toIntOrNull() ?: 0
            val width = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)
            val height = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
            val turned = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) % 180 != 0
            return asset(
                file,
                AssetKind.VIDEO,
                if (turned) height else width,
                if (turned) width else height,
                number(MediaMetadataRetriever.METADATA_KEY_DURATION).toDouble()
            )
        } catch (error: RuntimeException) {
            throw IOException("The video could not be read.", error)
        } finally {
            metadata.release()
        }
    }

    private fun asset(file: File, kind: AssetKind, width: Int, height: Int, durationMs: Double? = null) =
        Asset(
            uri = Uri.fromFile(file).toString(),
            kind = kind,
            width = width.coerceAtLeast(0).toUInt(),
            height = height.coerceAtLeast(0).toUInt(),
            durationMs = durationMs
        )
}
