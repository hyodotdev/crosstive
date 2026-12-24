package io.github.hyodotdev.crosstive.imagepicker

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.webkit.MimeTypeMap
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.core.content.FileProvider
import androidx.exifinterface.media.ExifInterface
import com.canhub.cropper.CropImage
import com.canhub.cropper.CropImageContract
import com.canhub.cropper.CropImageContractOptions
import com.canhub.cropper.CropImageOptions
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the ImagePicker module. */
class ImagePickerModule : ImagePickerSpec {
    private val context get() = Crosstive.applicationContext

    /** Held while a picker is open. */
    private val open = Mutex()

    /** What was open when Android ended the process before this one. Guarded by [open]. */
    private var restored = OpenScreen.restored()

    override suspend fun pick(media: PickedMedia, limit: UInt): List<Asset> = whileOpen {
        val request = PickVisualMediaRequest.Builder()
            .setMediaType(
                when (media) {
                    PickedMedia.IMAGES, PickedMedia.LIVE_PHOTOS -> PickVisualMedia.ImageOnly
                    PickedMedia.VIDEOS -> PickVisualMedia.VideoOnly
                    PickedMedia.IMAGES_AND_VIDEOS -> PickVisualMedia.ImageAndVideo
                }
            )
            .setOrderedSelection(true)
            .build()
        val contract = when (limit) {
            1u -> PickVisualMedia()
            in 2u..mostAtOnce() -> PickMultipleVisualMedia(limit.toInt())
            else -> PickMultipleVisualMedia()
        }
        show(Purpose.Pick(limit.toInt(), media == PickedMedia.LIVE_PHOTOS)) {
            contract.createIntent(it, request)
        }
    }

    /** The system's picker refuses a higher limit. */
    private fun mostAtOnce(): UInt = when {
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU -> 100u
        else -> MediaStore.getPickImagesMaxLimit().toUInt()
    }

    override suspend fun pickCropped(aspect: Aspect): Asset? = whileOpen {
        val purpose = Purpose.ChooseToCrop(aspect.width.toInt(), aspect.height.toInt())
        val request = PickVisualMediaRequest(PickVisualMedia.ImageOnly)
        show(purpose) { PickVisualMedia().createIntent(it, request) }.firstOrNull()
    }

    override suspend fun capture(options: CaptureOptions): Asset? = whileOpen {
        if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) {
            throw ImagePickerError.Unavailable()
        }
        if (Crosstive.currentActivity == null) throw ImagePickerError.Busy()
        // The camera app needs no permission of this app, unless the app declares it for itself.
        if (declaresCamera() && !Crosstive.requestPermissions(Manifest.permission.CAMERA)) {
            throw ImagePickerError.PermissionDenied()
        }
        val isVideo = options.kind == AssetKind.VIDEO
        val file = reading { newFile(if (isVideo) "mp4" else "jpg").apply { createNewFile() } }
        val target = shared(file)
        val contract = if (isVideo) CaptureVideo(options) else CapturePhoto(options)
        try {
            show(Purpose.Capture(file, isVideo)) { contract.createIntent(it, target) }.firstOrNull()
        } catch (error: Throwable) {
            file.delete()
            throw error
        }
    }

    // Waits for a picker that is open instead of failing, so an app may ask while it starts.
    override suspend fun pendingResultAndroid(): List<Asset> = open.withLock {
        val screen = restored ?: return@withLock emptyList()
        restored = null
        val answer = withContext(Dispatchers.Main) { screen.await() } ?: return@withLock emptyList()
        finish(screen.purpose, answer)
    }

    /** Opens another app's or library's screen and returns what the user chose or took there. */
    private suspend fun show(purpose: Purpose, intent: (Context) -> Intent): List<Asset> {
        val answer = withContext(Dispatchers.Main) {
            val owner = Crosstive.currentActivity as? ComponentActivity ?: throw ImagePickerError.Busy()
            val screen = try {
                OpenScreen.open(owner, purpose, intent(owner))
            } catch (_: ActivityNotFoundException) {
                throw ImagePickerError.Unavailable()
            } catch (error: SecurityException) {
                throw ImagePickerError.Failed(error.toString())
            }
            screen.await()
        } ?: throw ImagePickerError.Failed("Android replaced the app's activity and lost the result.")
        return finish(purpose, answer)
    }

    /** The assets in [answer], after the screen that comes next, if any. Empty when the user closed one. */
    private suspend fun finish(purpose: Purpose, answer: ActivityResult): List<Asset> = when (purpose) {
        is Purpose.Pick -> {
            val chosen = PickMultipleVisualMedia().parseResult(answer.resultCode, answer.data)
            reading {
                (
                    if (purpose.limit >
                        0
                    ) {
                        chosen.take(purpose.limit)
                    } else {
                        chosen
                    }
                    ).map { copy(it, purpose.withVideo) }
            }
        }

        is Purpose.ChooseToCrop -> {
            val chosen = PickVisualMedia().parseResult(answer.resultCode, answer.data)
            if (chosen == null) {
                emptyList()
            } else {
                val input = CropImageContractOptions(chosen, cropping(purpose))
                show(Purpose.Crop) { CropImageContract().createIntent(it, input) }
            }
        }

        Purpose.Crop -> {
            val result = CropImageContract().parseResult(answer.resultCode, answer.data)
            val cropped = result.uriContent?.lastPathSegment
            when {
                result == CropImage.CancelledResult -> emptyList()
                cropped == null -> throw ImagePickerError.Failed(result.error.toString())
                else -> reading { listOf(image(File(directory(), cropped))) }
            }
        }

        is Purpose.Capture -> reading { taken(purpose, answer.resultCode == Activity.RESULT_OK) }
    }

    private fun taken(capture: Purpose.Capture, isTaken: Boolean): List<Asset> {
        val file = capture.file
        if (isTaken && file.length() > 0) return listOf(if (capture.isVideo) video(file) else image(file))
        file.delete()
        if (isTaken) throw ImagePickerError.Failed("The camera app saved nothing.")
        return emptyList()
    }

    private fun declaresCamera(): Boolean {
        val packages = context.packageManager
        val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val flags = PackageManager.PackageInfoFlags.of(PackageManager.GET_PERMISSIONS.toLong())
            packages.getPackageInfo(context.packageName, flags)
        } else {
            packages.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS)
        }
        return info.requestedPermissions.orEmpty().contains(Manifest.permission.CAMERA)
    }

    private fun cropping(aspect: Purpose.ChooseToCrop): CropImageOptions {
        // The activity knows an appearance that the app set itself.
        val resources = (Crosstive.currentActivity ?: context).resources
        val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK ==
            Configuration.UI_MODE_NIGHT_YES
        val background = if (night) Color.BLACK else Color.WHITE
        val content = if (night) Color.WHITE else Color.BLACK
        return CropImageOptions(
            // Otherwise the screen leaves its own file in the cache.
            customOutputUri = shared(newFile("jpg")),
            fixAspectRatio = true,
            aspectRatioX = aspect.width.coerceAtLeast(1),
            aspectRatioY = aspect.height.coerceAtLeast(1),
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
    private fun copy(uri: Uri, withVideo: Boolean): Asset {
        val resolver = context.contentResolver
        val type = resolver.getType(uri).orEmpty()
        val extension = MimeTypeMap.getSingleton().getExtensionFromMimeType(type) ?: "jpg"
        val file = newFile(extension)
        val source = resolver.openInputStream(uri) ?: throw IOException("$uri did not open.")
        source.use { input -> file.outputStream().use(input::copyTo) }
        if (type.startsWith("video/")) return video(file)
        val photo = image(file)
        if (!withVideo) return photo
        val target = newFile("mp4")
        return if (MotionPhoto.copyVideo(file, target)) {
            photo.copy(videoUri = Uri.fromFile(target).toString())
        } else {
            photo
        }
    }

    private fun newFile(extension: String) = File(directory(), "${UUID.randomUUID()}.$extension")

    private fun directory() = File(context.cacheDir, "crosstive-image-picker").apply { mkdirs() }

    /** The address at which another screen writes [file]. */
    private fun shared(file: File): Uri =
        FileProvider.getUriForFile(context, "${context.packageName}.crosstive.imagepicker", file)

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
            durationMs = durationMs,
            videoUri = null
        )
}
