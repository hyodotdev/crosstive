package io.github.hyodotdev.crosstive.medialibrary

import android.Manifest
import android.app.Activity
import android.app.Application.ActivityLifecycleCallbacks
import android.app.RecoverableSecurityException
import android.content.ContentUris
import android.content.ContentValues
import android.content.IntentSender
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.media.MediaMetadataRetriever
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.MediaStore
import android.util.Size
import androidx.annotation.RequiresApi
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import kotlin.coroutines.resume
import kotlin.math.roundToInt
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the MediaLibrary module. */
class MediaLibraryModule : MediaLibrarySpec {
    private val context get() = Crosstive.applicationContext
    private val images = MediaStore.Images.Media.EXTERNAL_CONTENT_URI
    private val videos = MediaStore.Video.Media.EXTERNAL_CONTENT_URI

    private val photoPermission = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        Manifest.permission.READ_MEDIA_IMAGES
    } else {
        Manifest.permission.READ_EXTERNAL_STORAGE
    }

    /** What Android 13 and later want for videos, if the app declares it. */
    private val videoPermission by lazy {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return@lazy null
        val flags = PackageManager.PackageInfoFlags.of(PackageManager.GET_PERMISSIONS.toLong())
        val declared = context.packageManager.getPackageInfo(context.packageName, flags).requestedPermissions
        Manifest.permission.READ_MEDIA_VIDEO.takeIf { it in declared.orEmpty() }
    }

    private val access: MediaLibraryPermission
        get() = when {
            isGranted(photoPermission) -> MediaLibraryPermission.GRANTED

            isGranted(Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED) -> MediaLibraryPermission.LIMITED

            Crosstive.permissionAccess(photoPermission) == PermissionAccess.NOT_ASKED ->
                MediaLibraryPermission.NOT_ASKED

            else -> MediaLibraryPermission.DENIED
        }

    private fun isGranted(permission: String): Boolean =
        context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    override suspend fun permission(): MediaLibraryPermission = access

    override suspend fun requestPermission(): MediaLibraryPermission {
        when (access) {
            MediaLibraryPermission.DENIED, MediaLibraryPermission.NOT_ASKED -> {
                requireScreen()
                // Android 14 adds "Select photos".
                val selected = Manifest.permission.READ_MEDIA_VISUAL_USER_SELECTED
                    .takeIf { Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE }
                val permissions = listOfNotNull(photoPermission, videoPermission, selected)
                Crosstive.requestPermissions(*permissions.toTypedArray())
            }

            // An app that lists videos since an update: Android gives them to one that has the photos.
            MediaLibraryPermission.GRANTED -> videoPermission?.let { Crosstive.requestPermissions(it) }

            MediaLibraryPermission.LIMITED -> Unit
        }
        return access
    }

    override suspend fun photos(options: PageOptions): List<Photo> = withContext(Dispatchers.IO) {
        requireAccess()
        entries(images, options, MediaStore.Images.Media.ORIENTATION)
            .map { Photo(id = it.id, width = it.width, height = it.height, createdAt = it.createdAt) }
    }

    override suspend fun videos(options: PageOptions): List<LibraryVideo> = withContext(Dispatchers.IO) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val permission = videoPermission ?: throw MediaLibraryError.Failed(
                "Add `android.permission.READ_MEDIA_VIDEO` to `android.permissions` in crosstive.json."
            )
            if (access == MediaLibraryPermission.GRANTED && !isGranted(permission)) {
                throw MediaLibraryError.PermissionDenied()
            }
        }
        requireAccess()
        val columns = listOfNotNull(
            MediaStore.Video.Media.DURATION,
            // Before Android 10 the library does not know how a video is turned.
            MediaStore.Video.Media.ORIENTATION.takeIf { Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q }
        )
        entries(videos, options, *columns.toTypedArray()).map {
            LibraryVideo(
                id = it.id,
                width = it.width,
                height = it.height,
                createdAt = it.createdAt,
                durationMs = it.durationMs
            )
        }
    }

    /** One row of the photos or the videos. */
    private class Entry(
        val id: String,
        val width: UInt,
        val height: UInt,
        val createdAt: Double?,
        val durationMs: Double
    )

    /** A page of [collection], newest first. [extra] names the columns not every collection has. */
    private fun entries(collection: Uri, options: PageOptions, vararg extra: String): List<Entry> {
        val columns = listOf(
            MediaStore.MediaColumns._ID,
            MediaStore.MediaColumns.WIDTH,
            MediaStore.MediaColumns.HEIGHT,
            MediaStore.MediaColumns.DATE_TAKEN,
            MediaStore.MediaColumns.DATE_ADDED,
            *extra
        )
        // `createdAt` below, in SQL.
        val order = "ifnull(nullif(${MediaStore.MediaColumns.DATE_TAKEN}, 0) / 1000, " +
            "${MediaStore.MediaColumns.DATE_ADDED}) DESC, ${MediaStore.MediaColumns._ID} DESC"
        val cursor = context.contentResolver.query(collection, columns.toTypedArray(), null, null, order)
            ?: throw MediaLibraryError.Failed("The photo library did not answer.")
        val offset = (options.offset ?: 0u).toLong()
        val limit = (options.limit ?: 50u).toLong()
        cursor.use { rows ->
            // `0` for a column that is not in [columns].
            fun number(column: String): Long =
                columns.indexOf(column).let { index -> if (index < 0) 0 else rows.getLong(index) }

            val end = minOf(offset + limit, rows.count.toLong())
            return (offset until end).map { position ->
                rows.moveToPosition(position.toInt())
                // Taken is in milliseconds and often missing; added is in seconds.
                val taken = number(MediaStore.MediaColumns.DATE_TAKEN)
                val added = number(MediaStore.MediaColumns.DATE_ADDED)
                // The library stores the size before the picture is turned upright.
                val turned = number(MediaStore.MediaColumns.ORIENTATION) % 180 != 0L
                val width = number(MediaStore.MediaColumns.WIDTH).toUInt()
                val height = number(MediaStore.MediaColumns.HEIGHT).toUInt()
                Entry(
                    id = number(MediaStore.MediaColumns._ID).toString(),
                    width = if (turned) height else width,
                    height = if (turned) width else height,
                    createdAt = (if (taken > 0) taken else added * 1000).takeIf { it > 0 }?.toDouble(),
                    durationMs = number(MediaStore.MediaColumns.DURATION).toDouble()
                )
            }
        }
    }

    /** A photo or a video the app may read. [version] changes when the user edits it, which keeps the ID. */
    private class Item(val uri: Uri, val isVideo: Boolean, val version: Long)

    private fun find(id: String): Item? {
        val number = id.toLongOrNull() ?: return null
        val file = ContentUris.withAppendedId(MediaStore.Files.getContentUri("external"), number)
        val columns = arrayOf(
            MediaStore.Files.FileColumns.MEDIA_TYPE,
            MediaStore.Files.FileColumns.DATE_MODIFIED
        )
        val (type, version) = context.contentResolver.query(file, columns, null, null, null)
            ?.use { if (it.moveToFirst()) it.getInt(0) to it.getLong(1) else null }
            ?: return null
        return when (type) {
            MediaStore.Files.FileColumns.MEDIA_TYPE_IMAGE ->
                Item(ContentUris.withAppendedId(images, number), isVideo = false, version)

            MediaStore.Files.FileColumns.MEDIA_TYPE_VIDEO ->
                Item(ContentUris.withAppendedId(videos, number), isVideo = true, version)

            else -> null
        }
    }

    override suspend fun thumbnail(id: String, size: UInt): String = withContext(Dispatchers.IO) {
        requireAccess()
        val item = find(id) ?: throw MediaLibraryError.NotFound()
        val file = File(context.cacheDir, "crosstive-thumbnails/$id/${item.version}-$size.jpg")
        if (!file.exists()) {
            try {
                file.parentFile?.listFiles { old -> !old.name.startsWith("${item.version}-") }
                    ?.forEach(File::delete)
                val longer = size.coerceIn(1u, Int.MAX_VALUE.toUInt()).toInt()
                write(decode(item, longer), file)
            } catch (missing: FileNotFoundException) {
                throw MediaLibraryError.NotFound()
            } catch (error: ImageDecoder.DecodeException) {
                throw MediaLibraryError.Unreadable()
            } catch (error: MediaLibraryError) {
                throw error
            } catch (error: Exception) {
                throw MediaLibraryError.Failed(error.message ?: "The file could not be read.")
            }
        }
        Uri.fromFile(file).toString()
    }

    override suspend fun save(uri: String, options: SaveOptions): String = withContext(Dispatchers.IO) {
        // The file first: a wrong one is no reason to ask the user.
        val source = Uri.parse(uri).takeIf { it.scheme == "file" }?.path?.let(::File)
        val media = source?.let(SavedMedia::of) ?: throw MediaLibraryError.Unreadable()
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                insertWithFreeName(media, options.album)
            } else {
                requireWriting()
                copyAndScan(media, options.album)
            }
        } catch (error: IOException) {
            throw MediaLibraryError.Failed(error.toString())
        } catch (error: IllegalArgumentException) {
            // A type the library does not hold, or a storage that is gone.
            throw MediaLibraryError.Failed(error.toString())
        } catch (error: SecurityException) {
            throw MediaLibraryError.Failed(error.toString())
        }
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun insertWithFreeName(media: SavedMedia, album: String?): String = try {
        insert(media, media.name, album)
    } catch (_: IllegalStateException) {
        // Android numbers files with the same name, and gives up after 32.
        try {
            insert(media, media.uniqueName(), album)
        } catch (error: IllegalStateException) {
            throw MediaLibraryError.Failed(error.toString())
        }
    }

    /** Adds [media] through the library, which needs no permission for what an app adds itself. */
    @RequiresApi(Build.VERSION_CODES.Q)
    private fun insert(media: SavedMedia, name: String, album: String?): String {
        val resolver = context.contentResolver
        val collection = if (media.isVideo) {
            MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        } else {
            MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        }
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, media.type)
            put(MediaStore.MediaColumns.RELATIVE_PATH, media.directory(album))
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val added = resolver.insert(collection, values)
            ?: throw IOException("The photo library took no new entry.")
        try {
            val output = resolver.openOutputStream(added) ?: throw IOException("$added did not open.")
            output.use { to -> media.file.inputStream().use { it.copyTo(to) } }
            // Other apps see it from here on.
            val done = ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }
            if (resolver.update(added, done, null, null) == 0) throw IOException("$added is gone.")
        } catch (error: Exception) {
            // Only the unfinished entry made above.
            runCatching { resolver.delete(added, null, null) }
            throw error
        }
        return ContentUris.parseId(added).toString()
    }

    /** Before Android 10 the library holds what lies in the shared folders. */
    private suspend fun copyAndScan(media: SavedMedia, album: String?): String {
        val directory = File(storage(), media.directory(album))
        directory.mkdirs()
        val base = media.name.substringBeforeLast('.')
        val extension = media.name.substringAfterLast('.')
        val file = generateSequence(0) { it + 1 }
            .map { File(directory, if (it == 0) media.name else "$base ($it).$extension") }
            .first { it.createNewFile() }
        try {
            media.file.copyTo(file, overwrite = true)
            val added = suspendCancellableCoroutine<Uri?> { waiting ->
                MediaScannerConnection.scanFile(context, arrayOf(file.path), arrayOf(media.type)) { _, uri ->
                    waiting.resume(uri)
                }
            } ?: throw IOException("The photo library did not take the file.")
            return ContentUris.parseId(added).toString()
        } catch (error: Exception) {
            // Only the copy made above.
            file.delete()
            throw error
        }
    }

    /** The shared storage of the device itself, where the app's own folder is `Android/data/...`. */
    private fun storage(): String {
        val own = context.getExternalFilesDir(null) ?: throw IOException("The shared storage is not there.")
        return own.path.substringBefore("/Android/data/")
    }

    /** Whether the file of [item] lies on the device itself, not on an SD card. */
    private fun isOnDevice(item: Uri): Boolean {
        val columns = arrayOf(MediaStore.MediaColumns.DATA)
        val path = context.contentResolver.query(item, columns, null, null, null)
            ?.use { if (it.moveToFirst()) it.getString(0) else null }
        return path == null || path.startsWith("${storage()}/")
    }

    override suspend fun remove(ids: List<String>): Boolean = withContext(Dispatchers.IO) {
        requireAccess()
        val items = ids.distinct().map { find(it)?.uri ?: throw MediaLibraryError.NotFound() }
        if (items.isEmpty()) return@withContext true
        try {
            when {
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.R -> {
                    ask(MediaStore.createDeleteRequest(context.contentResolver, items).intentSender)
                    ids.all { find(it) == null }
                }

                Build.VERSION.SDK_INT == Build.VERSION_CODES.Q -> items.all { removeAsking(it) }

                else -> {
                    requireWriting()
                    // Android would drop such a photo from the library and leave its file on the card.
                    if (!items.all(::isOnDevice)) {
                        throw MediaLibraryError.Failed("Before Android 10 no app may delete from an SD card.")
                    }
                    items.forEach { context.contentResolver.delete(it, null, null) }
                    true
                }
            }
        } catch (error: IllegalArgumentException) {
            // More than one question can hold.
            throw MediaLibraryError.Failed(error.toString())
        } catch (error: SecurityException) {
            throw MediaLibraryError.Failed(error.toString())
        } catch (error: IOException) {
            throw MediaLibraryError.Failed(error.toString())
        }
    }

    /** Android 10 asks about each file that another app added. Returns `false` when the user declined. */
    @RequiresApi(Build.VERSION_CODES.Q)
    private suspend fun removeAsking(item: Uri): Boolean {
        val resolver = context.contentResolver
        try {
            resolver.delete(item, null, null)
            return true
        } catch (refused: RecoverableSecurityException) {
            ask(refused.userAction.actionIntent.intentSender)
        }
        return try {
            resolver.delete(item, null, null)
            true
        } catch (_: RecoverableSecurityException) {
            false
        }
    }

    /**
     * Shows a question of Android's over the app until the user answered. The caller looks at the
     * library for the answer, which holds even when the activity was replaced meanwhile.
     */
    private suspend fun ask(question: IntentSender) = withContext(Dispatchers.Main) {
        val activity = Crosstive.currentActivity
            ?: throw MediaLibraryError.Busy()
        val answered = CompletableDeferred<Unit>()
        val resumed = object : ActivityLifecycleCallbacks {
            override fun onActivityResumed(resumed: Activity) {
                answered.complete(Unit)
            }

            override fun onActivityCreated(created: Activity, state: Bundle?) = Unit

            override fun onActivityStarted(started: Activity) = Unit

            override fun onActivityPaused(paused: Activity) = Unit

            override fun onActivityStopped(stopped: Activity) = Unit

            override fun onActivitySaveInstanceState(saved: Activity, state: Bundle) = Unit

            override fun onActivityDestroyed(destroyed: Activity) = Unit
        }
        val application = activity.application
        application.registerActivityLifecycleCallbacks(resumed)
        try {
            // Android shows the question only to a caller that asks for a result.
            activity.startIntentSenderForResult(question, QUESTION, null, 0, 0, 0)
            answered.await()
        } catch (error: IntentSender.SendIntentException) {
            throw MediaLibraryError.Failed(error.toString())
        } finally {
            application.unregisterActivityLifecycleCallbacks(resumed)
        }
    }

    /** Writes beside [file] first, so no call ever returns half a JPEG. */
    private fun write(bitmap: Bitmap, file: File) {
        file.parentFile?.mkdirs()
        val partial = File.createTempFile("thumbnail", null, context.cacheDir)
        try {
            val isWritten = partial.outputStream().use { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it) }
            // `compress` returns `false` for a full disk instead of throwing.
            check(isWritten && partial.renameTo(file)) { "The thumbnail could not be written." }
        } finally {
            partial.delete()
        }
    }

    /** The picture, upright, with its longer side at [size] pixels or its own size if that is smaller. */
    private fun decode(item: Item, size: Int): Bitmap {
        val uri = item.uri
        val resolver = context.contentResolver
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            // The system's own thumbnail is quick, but holds half a screen at most.
            val stored = runCatching { resolver.loadThumbnail(uri, Size(size, size), null) }.getOrNull()
            if (stored != null && maxOf(stored.width, stored.height) >= size) return fit(stored, size)
        }
        if (item.isVideo) return fit(frame(uri), size)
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
            ?: throw MediaLibraryError.Unreadable()
        return fit(bitmap, size, degrees(uri))
    }

    /** A picture of the video at [uri], upright. */
    private fun frame(uri: Uri): Bitmap {
        val video = MediaMetadataRetriever()
        try {
            video.setDataSource(context, uri)
            return video.frameAtTime ?: throw MediaLibraryError.Unreadable()
        } catch (_: RuntimeException) {
            // A damaged file.
            throw MediaLibraryError.Unreadable()
        } finally {
            video.release()
        }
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

    /** Before Android 10 the app asks to write, too. */
    private suspend fun requireWriting() {
        val permission = Manifest.permission.WRITE_EXTERNAL_STORAGE
        if (isGranted(permission)) return
        requireScreen()
        if (!Crosstive.requestPermissions(permission)) throw MediaLibraryError.PermissionDenied()
    }

    private fun requireScreen() {
        if (!Crosstive.canAskPermissions) throw MediaLibraryError.Busy()
    }

    private fun requireAccess() {
        when (access) {
            MediaLibraryPermission.GRANTED, MediaLibraryPermission.LIMITED -> Unit

            MediaLibraryPermission.DENIED, MediaLibraryPermission.NOT_ASKED ->
                throw MediaLibraryError.PermissionDenied()
        }
    }

    private companion object {
        /** Request code of [ask], whose result nobody reads. */
        const val QUESTION = 0xC705
    }
}
