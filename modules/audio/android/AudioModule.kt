package io.github.hyodotdev.crosstive.audio

import android.Manifest
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.AudioManager
import android.media.AudioRecordingConfiguration
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.asExecutor
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Audio module. */
class AudioModule : AudioSpec {
    private val context get() = Crosstive.applicationContext
    private val progress = Broadcast<RecordingProgress>()
    private val interruptions = MutableSharedFlow<RecordingInterruption>(extraBufferCapacity = 16)
    private val playback = MutableSharedFlow<PlaybackStatus>(extraBufferCapacity = 64)
    private val failures = MutableSharedFlow<PlaybackFailure>(extraBufferCapacity = 16)
    private val sounds = ConcurrentHashMap<UInt, Entry>()
    private val nextSound = AtomicInteger(1)
    private var recording: Recorder? = null
    private var ticker: Job? = null

    /** A recording that [stopRecording] has not returned yet. */
    private class Recorder(val recorder: MediaRecorder, val file: File, val ticker: Job, started: Long) {
        var interrupted = false
        var silenced: AudioManager.AudioRecordingCallback? = null

        private val result: Recording? by lazy {
            ticker.cancel()
            val duration = secondsSince(started)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                silenced?.let(recorder::unregisterAudioRecordingCallback)
            }
            try {
                recorder.stop()
                Recording(Uri.fromFile(file).toString(), duration)
            } catch (error: RuntimeException) {
                // Stopping before any sound was encoded leaves no file.
                file.delete()
                null
            } finally {
                recorder.release()
            }
        }

        /** Stops the microphone the first time. Returns `null` when it recorded no sound. */
        fun finish(): Recording? = result
    }

    /** A loaded sound. */
    private class Entry(val player: MediaPlayer, val duration: Double) {
        @Volatile var finished = false

        /** Why the sound cannot play any more. */
        @Volatile var failure: String? = null
    }

    override suspend fun requestRecordingPermission(): MicrophoneAccess =
        if (Crosstive.requestPermissions(Manifest.permission.RECORD_AUDIO)) {
            MicrophoneAccess.GRANTED
        } else {
            MicrophoneAccess.DENIED
        }

    override suspend fun startRecording() {
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            throw AudioError.PermissionDenied()
        }
        val file = File(context.cacheDir, "recording-${System.currentTimeMillis()}.m4a")
        val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            MediaRecorder(context)
        } else {
            @Suppress("DEPRECATION")
            MediaRecorder()
        }
        synchronized(this) {
            if (recording != null) {
                recorder.release()
                throw AudioError.Busy()
            }
            try {
                recorder.apply {
                    setAudioSource(MediaRecorder.AudioSource.MIC)
                    setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                    setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                    setAudioSamplingRate(44_100)
                    setAudioEncodingBitRate(96_000)
                    setOutputFile(file.absolutePath)
                    prepare()
                    start()
                }
            } catch (error: Exception) {
                recorder.release()
                throw AudioError.Failed(error.message ?: "The microphone did not start.")
            }
            val started = SystemClock.elapsedRealtime()
            val ticker = Crosstive.scope.launch {
                while (isActive) {
                    delay(100)
                    // The loudest sample since the last call, out of 16-bit full scale.
                    val level = runCatching { recorder.maxAmplitude }.getOrDefault(0) / 32_767f
                    progress.send(RecordingProgress(secondsSince(started), level.coerceIn(0f, 1f)))
                }
            }
            recording = Recorder(recorder, file, ticker, started).also(::watch)
        }
    }

    /** Ends the recording when the microphone fails or the system silences it. */
    private fun watch(current: Recorder) {
        current.recorder.setOnErrorListener { _, what, extra ->
            interrupt(current, "The recorder failed: $what/$extra.")
        }
        // Older versions do not tell an app that a call silenced it.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        val silenced = object : AudioManager.AudioRecordingCallback() {
            override fun onRecordingConfigChanged(configs: List<AudioRecordingConfiguration>) {
                if (configs.any { it.isClientSilenced }) {
                    interrupt(current, "A call or another app took the microphone.")
                }
            }
        }
        current.silenced = silenced
        current.recorder.registerAudioRecordingCallback(Dispatchers.Default.asExecutor(), silenced)
    }

    /** Stops the microphone and keeps the file for [stopRecording]. */
    private fun interrupt(current: Recorder, message: String) {
        synchronized(this) {
            if (recording !== current || current.interrupted) return
            current.interrupted = true
        }
        val duration = current.finish()?.duration ?: 0.0
        interruptions.tryEmit(RecordingInterruption(duration, message))
    }

    private fun takeRecorder(): Recorder? = synchronized(this) { recording.also { recording = null } }

    override suspend fun stopRecording(): Recording {
        val current = takeRecorder() ?: throw AudioError.NotRecording()
        val file = current.finish()
        current.ticker.join()
        progress.delivered()
        return file ?: throw AudioError.Failed("The recording ended before it held any sound.")
    }

    override fun recordingProgress(): Flow<RecordingProgress> = progress.flow

    override fun recordingInterrupted(): Flow<RecordingInterruption> = interruptions

    override suspend fun load(uri: String): Sound {
        val player = MediaPlayer()
        val prepared = withContext(Dispatchers.Main) {
            suspendCancellableCoroutine<String?> { continuation ->
                try {
                    player.setAudioAttributes(
                        AudioAttributes.Builder()
                            .setUsage(AudioAttributes.USAGE_MEDIA)
                            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                            .build()
                    )
                    player.setDataSource(context, Uri.parse(uri))
                    player.setOnPreparedListener { continuation.resume(null) }
                    player.setOnErrorListener { _, what, extra ->
                        if (continuation.isActive) continuation.resume("The player failed: $what/$extra.")
                        true
                    }
                    player.prepareAsync()
                } catch (error: Exception) {
                    continuation.resume(error.message ?: "$uri cannot be opened.")
                }
            }
        }
        if (prepared != null) {
            player.release()
            throw AudioError.CannotLoad(prepared)
        }
        val id = nextSound.getAndIncrement().toUInt()
        // A live stream has no length, which the player reports as -1.
        val entry = Entry(player, player.duration.coerceAtLeast(0) / 1000.0)
        player.setOnCompletionListener {
            entry.finished = true
            playback.tryEmit(status(id, entry))
        }
        player.setOnErrorListener { _, what, extra ->
            if (entry.failure == null) {
                val message = "The player failed: $what/$extra."
                entry.failure = message
                playback.tryEmit(status(id, entry))
                failures.tryEmit(PlaybackFailure(id, message))
            }
            true
        }
        sounds[id] = entry
        return Sound(id, entry.duration)
    }

    override fun play(sound: UInt) {
        val entry = findPlayable(sound)
        if (entry.finished) {
            entry.finished = false
            entry.player.seekTo(0)
        }
        entry.player.start()
        playback.tryEmit(status(sound, entry))
        tick()
    }

    override fun pause(sound: UInt) {
        val entry = find(sound)
        if (entry.player.isPlaying) entry.player.pause()
        playback.tryEmit(status(sound, entry))
    }

    override fun seek(sound: UInt, seconds: Double) {
        val entry = findPlayable(sound)
        entry.finished = false
        entry.player.seekTo((seconds * 1000).toInt().coerceAtLeast(0))
    }

    override fun status(sound: UInt): PlaybackStatus = status(sound, find(sound))

    override fun unload(sound: UInt) {
        sounds.remove(sound)?.player?.release()
    }

    override fun playbackChanged(): Flow<PlaybackStatus> = playback

    override fun playbackFailed(): Flow<PlaybackFailure> = failures

    override fun javaScriptStopped() {
        // Only the JavaScript that is gone could ask for the file.
        takeRecorder()?.run {
            finish()
            file.delete()
        }
        sounds.keys.forEach(::unload)
    }

    private fun find(sound: UInt): Entry = sounds[sound] ?: throw AudioError.NotLoaded()

    /** A sound that failed has to be loaded again. */
    private fun findPlayable(sound: UInt): Entry =
        find(sound).also { entry -> entry.failure?.let { throw AudioError.Failed(it) } }

    private fun status(id: UInt, entry: Entry): PlaybackStatus {
        // A released player throws; it reports where it stopped.
        val position = if (entry.finished) {
            entry.duration
        } else {
            runCatching {
                entry.player.currentPosition /
                    1000.0
            }.getOrDefault(0.0)
        }
        val playing = runCatching { entry.player.isPlaying }.getOrDefault(false)
        return PlaybackStatus(id, position, entry.duration, playing, entry.finished)
    }

    /** Reports every playing sound four times a second until none plays. */
    @Synchronized
    private fun tick() {
        if (ticker?.isActive == true) return
        ticker = Crosstive.scope.launch {
            while (isActive) {
                delay(250)
                val playing = sounds.filter { (_, entry) ->
                    runCatching { entry.player.isPlaying }.getOrDefault(false)
                }
                if (playing.isEmpty()) break
                playing.forEach { (id, entry) -> playback.tryEmit(status(id, entry)) }
            }
        }
    }
}

private fun secondsSince(start: Long) = (SystemClock.elapsedRealtime() - start) / 1000.0
