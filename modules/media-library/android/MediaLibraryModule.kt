package io.github.hyodotdev.crosstive.medialibrary

import android.Manifest
import android.content.ContentUris
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.FileNotFoundException
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the MediaLibrary module. */
class MediaLibraryModule : MediaLibrarySpec {
    private val context get() = Crosstive.applicationContext
    private val images = MediaStore.Images.Media.EXTERNAL_CONTENT_URI

    /** What the system asks the user for; Android 14 adds "Select photos". */
    private val permissions = when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE ->
            arrayOf(
                Manifest.permission.READ_MEDIA_IMAGES,
                Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
            )

        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ->
            arrayOf(Manifest.permission.READ_MEDIA_IMAGES)

        else -> arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
    }

    /** The first permission is every photo; the second, the ones the user chose. */
    private val access: PhotoAccess
        get() = when {
            isGranted(permissions.first()) -> PhotoAccess.GRANTED
            permissions.any(::isGranted) -> PhotoAccess.LIMITED
            else -> PhotoAccess.DENIED
        }

    private fun isGranted(permission: String): Boolean =
        context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    override suspend fun requestPermission(): PhotoAccess {
        if (access == PhotoAccess.DENIED) Crosstive.requestPermissions(*permissions)
        return access
    }

    override suspend fun photos(offset: UInt, limit: UInt): List<Photo> = withContext(Dispatchers.IO) {
        requireAccess()
        val columns = arrayOf(
            MediaStore.Images.Media._ID,
            MediaStore.Images.Media.WIDTH,
            MediaStore.Images.Media.HEIGHT,
            MediaStore.Images.Media.ORIENTATION,
            MediaStore.Images.Media.DATE_TAKEN,
            MediaStore.Images.Media.DATE_ADDED
        )
        // `created` below, in SQL.
        val order = "ifnull(nullif(${MediaStore.Images.Media.DATE_TAKEN}, 0) / 1000, " +
            "${MediaStore.Images.Media.DATE_ADDED}) DESC, ${MediaStore.Images.Media._ID} DESC"
        val cursor = context.contentResolver.query(images, columns, null, null, order)
            ?: throw MediaLibraryError.Failed("The photo library did not answer.")
        cursor.use {
            val end = minOf(offset.toLong() + limit.toLong(), it.count.toLong()).toInt()
            (offset.toLong() until end).map { index ->
                it.moveToPosition(index.toInt())
                // Taken is in milliseconds and often missing; added is in seconds.
                val taken = it.getLong(4)
                // The library stores the size before the photo is turned upright.
                val turned = it.getInt(3) % 180 != 0
                Photo(
                    id = it.getLong(0).toString(),
                    width = it.getInt(if (turned) 2 else 1).toUInt(),
                    height = it.getInt(if (turned) 1 else 2).toUInt(),
                    created = if (taken > 0) taken / 1000.0 else it.getLong(5).toDouble()
                )
            }
        }
    }

    override suspend fun thumbnail(id: String, size: UInt): String = withContext(Dispatchers.IO) {
        requireAccess()
        val uri = id.toLongOrNull()?.let { ContentUris.withAppendedId(images, it) }
            ?: throw MediaLibraryError.NotFound()
        val file = File(context.cacheDir, "crosstive-thumbnails/$id-$size.jpg")
        if (!file.exists()) {
            try {
                val longer = size.coerceIn(1u, Int.MAX_VALUE.toUInt()).toInt()
                write(decode(uri, longer), file)
            } catch (missing: FileNotFoundException) {
                throw MediaLibraryError.NotFound()
            } catch (error: Exception) {
                throw MediaLibraryError.Failed(error.message ?: "The photo could not be read.")
            }
        }
        Uri.fromFile(file).toString()
    }

    /** Writes beside [file] first, so no call ever returns half a JPEG. */
    private fun write(bitmap: Bitmap, file: File) {
        file.parentFile?.mkdirs()
        val partial = File.createTempFile("thumbnail", null, context.cacheDir)
        try {
            partial.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it) }
            check(partial.renameTo(file)) { "The thumbnail could not be written." }
        } finally {
            partial.delete()
        }
    }

    /** The photo, upright, with its longer side at [size] pixels or its own size if that is smaller. */
    private fun decode(uri: Uri, size: Int): Bitmap {
        val resolver = context.contentResolver
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // The system's own thumbnail is quick, but holds half a screen at most.
            val stored = runCatching { resolver.loadThumbnail(uri, Size(size, size), null) }.getOrNull()
            if (stored != null && maxOf(stored.width, stored.height) >= size) return fit(stored, size)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(resolver, uri)) { decoder, info, _ ->
                val scale = scale(info.size.width, info.size.height, size)
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                decoder.setTargetSize(scaled(info.size.width, scale), scaled(info.size.height, scale))
            }
        }
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
        // Decode at the smallest power-of-two reduction that still covers `size`.
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= size) sample *= 2
        val options = BitmapFactory.Options().apply { inSampleSize = sample }
        val bitmap = resolver.openInputStream(uri).use { BitmapFactory.decodeStream(it, null, options) }
            ?: throw MediaLibraryError.Failed("The photo could not be decoded.")
        return fit(bitmap, size, degrees(uri))
    }

    /** [bitmap] scaled down to [size] and turned by [degrees]. */
    private fun fit(bitmap: Bitmap, size: Int, degrees: Int = 0): Bitmap {
        val scale = scale(bitmap.width, bitmap.height, size)
        val matrix = Matrix().apply {
            postScale(scale.toFloat(), scale.toFloat())
            postRotate(degrees.toFloat())
        }
        return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    }

    private fun scale(width: Int, height: Int, size: Int): Double =
        minOf(1.0, size.toDouble() / maxOf(width, height))

    private fun scaled(length: Int, scale: Double): Int = (length * scale).roundToInt().coerceAtLeast(1)

    /** How far the photo is turned clockwise to be upright. */
    private fun degrees(uri: Uri): Int {
        val columns = arrayOf(MediaStore.Images.Media.ORIENTATION)
        return context.contentResolver.query(uri, columns, null, null, null)
            ?.use { if (it.moveToFirst()) it.getInt(0) else 0 } ?: 0
    }

    private fun requireAccess() {
        if (access == PhotoAccess.DENIED) throw MediaLibraryError.PermissionDenied()
    }
}
