package io.github.hyodotdev.crosstive.videothumbnails

import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the VideoThumbnails module. */
class VideoThumbnailsModule : VideoThumbnailsSpec {
    override suspend fun generate(uri: String, options: ThumbnailOptions): Thumbnail =
        withContext(Dispatchers.IO) {
            val maxSize = options.maxSize?.coerceIn(1u, Int.MAX_VALUE.toUInt())?.toInt()
            val frame = read(uri, options.positionMs ?: 0.0, maxSize)
            val directory = File(Crosstive.applicationContext.cacheDir, "crosstive-video-thumbnails")
            val file = File(directory, "${UUID.randomUUID()}.jpg")
            try {
                directory.mkdirs()
                val percent = ((options.quality ?: 0.8).coerceIn(0.0, 1.0) * 100).roundToInt()
                val isWritten =
                    file.outputStream().use { frame.compress(Bitmap.CompressFormat.JPEG, percent, it) }
                // `compress` returns `false` for a full disk instead of throwing.
                if (!isWritten) throw IOException("Android could not write the picture.")
            } catch (error: IOException) {
                file.delete()
                throw VideoThumbnailsError.Failed(error.message ?: error.toString())
            }
            Thumbnail(Uri.fromFile(file).toString(), frame.width.toUInt(), frame.height.toUInt())
        }

    /** The key frame nearest to [positionMs], upright and at most [maxSize] pixels on its longest side. */
    private fun read(uri: String, positionMs: Double, maxSize: Int?): Bitmap {
        val source = Uri.parse(uri)
        val retriever = MediaMetadataRetriever()
        try {
            // `android.resource` is how a release build names a video bundled with the app.
            when (source.scheme) {
                "file" -> retriever.setDataSource(source.path)
                "android.resource" -> retriever.setDataSource(Crosstive.applicationContext, source)
                "https" -> retriever.setDataSource(uri, emptyMap())
                else -> throw VideoThumbnailsError.Unreadable()
            }
            val timeUs = if (positionMs.isFinite()) (positionMs.coerceAtLeast(0.0) * 1000).toLong() else 0L
            val option = MediaMetadataRetriever.OPTION_CLOSEST_SYNC
            // Decodes at the smaller size where the system can, so a 4K frame never fills the memory.
            val frame = if (maxSize != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                // It would also enlarge a video smaller than `maxSize`.
                val size = minOf(maxSize, retriever.longestSide() ?: maxSize)
                retriever.getScaledFrameAtTime(timeUs, option, size, size)
            } else {
                retriever.getFrameAtTime(timeUs, option)
            } ?: throw VideoThumbnailsError.Unreadable()
            val scale = minOf(1f, (maxSize ?: Int.MAX_VALUE).toFloat() / maxOf(frame.width, frame.height))
            if (scale == 1f) return frame
            return Bitmap.createScaledBitmap(
                frame,
                (frame.width * scale).roundToInt().coerceAtLeast(1),
                (frame.height * scale).roundToInt().coerceAtLeast(1),
                true
            )
        } catch (_: RuntimeException) {
            // The retriever throws this for a file or stream it cannot open.
            throw VideoThumbnailsError.Unreadable()
        } finally {
            retriever.release()
        }
    }

    private fun MediaMetadataRetriever.longestSide(): Int? = listOfNotNull(
        extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull(),
        extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull()
    ).maxOrNull()?.takeIf { it > 0 }
}
