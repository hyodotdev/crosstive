package io.github.hyodotdev.crosstive.videocompressor

import android.media.MediaMetadataRetriever
import android.net.Uri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.util.UnstableApi
import androidx.media3.effect.Presentation
import androidx.media3.transformer.Composition
import androidx.media3.transformer.DefaultEncoderFactory
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.Effects
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.ProgressHolder
import androidx.media3.transformer.Transformer
import androidx.media3.transformer.VideoEncoderSettings
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.util.UUID
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.roundToInt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.supervisorScope
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the VideoCompressor module. */
class VideoCompressorModule : VideoCompressorSpec {
    private val context get() = Crosstive.applicationContext
    private val progress = Broadcast<CompressProgress>()

    /** The compression that runs. */
    private var running: Deferred<VideoMetadata>? = null

    /** A video file and what it says about itself. */
    private class Source(
        /** As the app wrote it, so that it can tell whether the file is the same. */
        val uri: String,
        val file: File,
        val width: Int,
        val height: Int,
        val durationMs: Double,
        val hasAudio: Boolean
    ) {
        val bytes = file.length().toDouble()
        val metadata get() =
            VideoMetadata(uri, width.toUInt(), height.toUInt(), durationMs, bytes)
    }

    /** The shortest side and video bit rate a compression writes. */
    private class Target(val shortSide: Int?, val bitrate: Int)

    override suspend fun metadata(uri: String): VideoMetadata =
        withContext(Dispatchers.IO) { open(uri).metadata }

    override suspend fun compress(uri: String, options: CompressOptions): VideoMetadata = supervisorScope {
        val work = async(start = CoroutineStart.LAZY) { encode(uri, options) }
        synchronized(this@VideoCompressorModule) {
            if (running != null) {
                work.cancel()
                throw VideoCompressorError.Busy()
            }
            running = work
        }
        try {
            work.await()
        } catch (error: CancellationException) {
            // The caller went away, or `cancel` stopped the work.
            ensureActive()
            throw VideoCompressorError.Cancelled()
        } finally {
            synchronized(this@VideoCompressorModule) { running = null }
            withContext(NonCancellable) { progress.delivered() }
        }
    }

    override fun cancel() {
        synchronized(this) { running }?.cancel()
    }

    override fun progressed(): Flow<CompressProgress> = progress.flow

    // Only the JavaScript that is gone waited for the file.
    override fun javaScriptStopped() = cancel()

    private suspend fun encode(uri: String, options: CompressOptions): VideoMetadata {
        val source = withContext(Dispatchers.IO) { open(uri) }
        options.skipBelowBytes?.let { if (source.bytes < it) return source.metadata }
        val target = target(source, options) ?: return source.metadata
        val directory = File(context.cacheDir, "crosstive-video-compressor")
        val file = File(directory, "${UUID.randomUUID()}.mp4")
        try {
            directory.mkdirs()
            export(source, file, target)
            progress.send(CompressProgress(1.0))
            return withContext(Dispatchers.IO) { open(Uri.fromFile(file).toString()).metadata }
        } catch (error: Throwable) {
            file.delete()
            throw error
        }
    }

    private fun open(uri: String): Source {
        val path = Uri.parse(uri).takeIf { it.scheme == "file" }?.path
            ?: throw VideoCompressorError.Unreadable()
        val retriever = MediaMetadataRetriever()
        try {
            retriever.setDataSource(path)

            fun number(key: Int) = retriever.extractMetadata(key)?.toDoubleOrNull()
            val width = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toInt()
            val height = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toInt()
            val durationMs = number(MediaMetadataRetriever.METADATA_KEY_DURATION)
            if (width == null || height == null || durationMs == null ||
                width < 1 || height < 1 || durationMs <= 0
            ) {
                throw VideoCompressorError.Unreadable()
            }
            // The file stores the size before the video is turned upright.
            val turned = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION)?.toInt()?.rem(180) == 90
            return Source(
                uri,
                File(path),
                if (turned) height else width,
                if (turned) width else height,
                durationMs,
                retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO) != null
            )
        } catch (_: RuntimeException) {
            // The retriever throws this for a file it cannot open.
            throw VideoCompressorError.Unreadable()
        } finally {
            retriever.release()
        }
    }

    /** What to encode the source as; `null` when encoding would not make it smaller. */
    private fun target(source: Source, options: CompressOptions): Target? {
        val longest = maxOf(source.width, source.height)
        val limit = (options.maxSize ?: 1280u).coerceIn(2u, Int.MAX_VALUE.toUInt()).toInt()
        val scale = minOf(1.0, limit.toDouble() / longest)
        // Encoders take even sizes only.
        val width = ((source.width * scale / 2).roundToInt() * 2).coerceAtLeast(2)
        val height = ((source.height * scale / 2).roundToInt() * 2).coerceAtLeast(2)
        // A tenth of a bit for each pixel of 30 frames a second: 2.8 Mbit/s at 1280 × 720.
        val wanted = options.bitrate?.toDouble() ?: (0.1 * width * height * 30)
        val present = source.bytes * 8 / (source.durationMs / 1000)
        if (scale == 1.0 && present <= wanted) return null
        val bitrate = minOf(wanted, present).coerceIn(1.0, Int.MAX_VALUE.toDouble()).toInt()
        return Target(minOf(width, height).takeIf { scale < 1.0 }, bitrate)
    }

    /** Writes the source as H.264 and AAC. A transformer lives on the main thread. */
    @OptIn(UnstableApi::class)
    private suspend fun export(source: Source, file: File, target: Target) = withContext(Dispatchers.Main) {
        val transformer = Transformer.Builder(context)
            .setVideoMimeType(MimeTypes.VIDEO_H264)
            .setAudioMimeType(MimeTypes.AUDIO_AAC)
            .setEncoderFactory(
                // A bit rate that is set makes the transformer encode instead of copying the samples.
                DefaultEncoderFactory.Builder(context)
                    .setRequestedVideoEncoderSettings(
                        VideoEncoderSettings.Builder().setBitrate(target.bitrate).build()
                    )
                    .build()
            )
            .build()
        val size = target.shortSide?.let {
            // The other side keeps the shape of the picture, whichever way the video is turned.
            Presentation.createForShortSide(it).copyWithUnsetSideRoundedTo(2)
        }
        val item = EditedMediaItem.Builder(MediaItem.fromUri(Uri.fromFile(source.file)))
            .setEffects(Effects(emptyList(), listOfNotNull(size)))
            .build()
        // Naming a sound track for a silent video would add silence to the file.
        val kinds = setOfNotNull(C.TRACK_TYPE_VIDEO, C.TRACK_TYPE_AUDIO.takeIf { source.hasAudio })
        val composition = Composition.Builder(EditedMediaItemSequence.Builder(kinds).addItem(item).build())
            // H.264 here holds no HDR, so an HDR video is converted to standard colors.
            .setHdrMode(Composition.HDR_MODE_TONE_MAP_HDR_TO_SDR_USING_OPEN_GL)
            .build()
        val ticker = launch {
            val holder = ProgressHolder()
            while (isActive) {
                delay(250)
                if (transformer.getProgress(holder) == Transformer.PROGRESS_STATE_AVAILABLE) {
                    progress.send(CompressProgress(holder.progress / 100.0))
                }
            }
        }
        try {
            suspendCancellableCoroutine<Unit> { continuation ->
                transformer.addListener(object : Transformer.Listener {
                    override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                        continuation.resume(Unit)
                    }

                    override fun onError(
                        composition: Composition,
                        exportResult: ExportResult,
                        exportException: ExportException
                    ) {
                        continuation.resumeWithException(
                            VideoCompressorError.Failed(
                                exportException.message ?: exportException.errorCodeName
                            )
                        )
                    }
                })
                transformer.start(composition, file.path)
            }
        } catch (error: CancellationException) {
            // Back on the main thread, where the transformer may be stopped.
            transformer.cancel()
            throw error
        } finally {
            ticker.cancel()
        }
    }
}
