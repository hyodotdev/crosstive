package io.github.hyodotdev.crosstive.audio

import android.Manifest
import android.content.pm.PackageManager
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import java.util.concurrent.atomic.AtomicInteger
import kotlinx.coroutines.flow.Flow

/** The Kotlin implementation of the Audio module. */
class AudioModule : AudioSpec {
    private val context get() = Crosstive.applicationContext
    private val progress = Broadcast<RecordingProgress>()
    private val interruptions = Broadcast<RecordingInterruption>()
    private val heardSounds = Broadcast<HeardSound>()
    private val listeningEnds = Broadcast<ListeningInterruption>()
    private val playback = Broadcast<PlaybackStatus>()
    private val failures = Broadcast<PlaybackFailure>()

    /** The recording that [stopRecording] returns. */
    private var recorder: Recorder? = null
    private var listener: Listener? = null

    // What follows is used on `PlayerThread` only.
    private val sounds = mutableMapOf<UInt, LoadedSound>()
    private val focus = Focus(context, ::focusChanged)
    private val controls = Controls(context) { focus.take() }
    private val nextSound = AtomicInteger(1)

    /** Counts the reloads: nobody could unload a sound that was still loading at one. */
    private var reloads = 0

    override suspend fun requestPermission(): MicrophonePermission =
        if (Crosstive.requestPermissions(Manifest.permission.RECORD_AUDIO)) {
            MicrophonePermission.GRANTED
        } else {
            MicrophonePermission.DENIED
        }

    override suspend fun permission(): MicrophonePermission =
        when (Crosstive.permissionAccess(Manifest.permission.RECORD_AUDIO)) {
            PermissionAccess.GRANTED -> MicrophonePermission.GRANTED
            PermissionAccess.DENIED -> MicrophonePermission.DENIED
            PermissionAccess.NOT_ASKED -> MicrophonePermission.NOT_ASKED
        }

    private fun requirePermission() {
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            throw AudioError.PermissionDenied()
        }
    }

    override suspend fun microphones(): List<Microphone> = Microphones(context).all()

    override suspend fun startRecording(options: RecordingOptions?) {
        requirePermission()
        synchronized(this) {
            if (recorder != null) throw AudioError.Busy()
            val notification = options?.backgroundNotification
            if (notification != null) RecordingService.requirePermission(context)
            val new = Recorder(context, options, progress) {
                // Waits until the service was asked to start.
                synchronized(this) { RecordingService.stop() }
                interruptions.send(it)
            }
            try {
                notification?.let { RecordingService.start(context, it) }
            } catch (error: AudioError) {
                new.discard()
                throw error
            }
            recorder = new
        }
    }

    private fun recording(): Recorder = synchronized(this) { recorder } ?: throw AudioError.NotRecording()

    override suspend fun pauseRecording() = recording().pause()

    override suspend fun resumeRecording() = recording().resume()

    private fun takeRecorder(): Recorder? = synchronized(this) {
        // In the same step, since the next recording may start its own service right after it.
        RecordingService.stop()
        recorder.also { recorder = null }
    }

    override suspend fun stopRecording(): Recording {
        val current = takeRecorder() ?: throw AudioError.NotRecording()
        val file = current.stop()
        progress.delivered()
        return file ?: throw AudioError.Failed("The recording ended before it held any sound.")
    }

    override fun recordingProgressed(): Flow<RecordingProgress> = progress.flow

    override fun recordingInterrupted(): Flow<RecordingInterruption> = interruptions.flow

    override suspend fun startListening(options: ListeningOptions?) {
        requirePermission()
        synchronized(this) {
            if (listener != null) throw AudioError.Busy()
            listener = Listener(context, options, heardSounds) { message ->
                if (takeListener()) listeningEnds.send(ListeningInterruption(message))
            }
        }
    }

    override suspend fun stopListening() {
        if (takeListener()) heardSounds.delivered()
    }

    private fun takeListener(): Boolean {
        val current = synchronized(this) { listener.also { listener = null } }
        current?.stop()
        return current != null
    }

    override fun heard(): Flow<HeardSound> = heardSounds.flow

    override fun listeningInterrupted(): Flow<ListeningInterruption> = listeningEnds.flow

    override suspend fun load(uri: String): Sound = loadTracks(listOf(Track(uri, null, null, null, null)))

    override suspend fun loadTracks(tracks: List<Track>): Sound {
        if (tracks.isEmpty()) throw AudioError.InvalidInput("`tracks` is empty.")
        val (sound, reload) = PlayerThread.run {
            LoadedSound(context, nextSound.getAndIncrement().toUInt(), tracks, events) to reloads
        }
        val problem = try {
            sound.open()
        } catch (error: Throwable) {
            PlayerThread.run { sound.close() }
            throw error
        }
        return PlayerThread.run {
            if (problem != null) {
                sound.close()
                throw AudioError.Unreadable(problem)
            }
            if (reload != reloads) {
                sound.close()
                throw AudioError.Unreadable("The app reloaded.")
            }
            sound.use(focus.attributes)
            sounds[sound.id] = sound
            Sound(sound.id, sound.status().durationMs)
        }
    }

    /** Does [work] with the sound, on the thread of the players. */
    private fun <T> with(sound: UInt, work: LoadedSound.() -> T): T = PlayerThread.run {
        (sounds[sound] ?: throw AudioError.NotFound()).work()
    }

    override fun addTracks(sound: UInt, tracks: List<Track>, position: UInt?) =
        with(sound) { add(context, tracks, position) }

    override fun removeTrack(sound: UInt, track: UInt) = with(sound) { remove(track) }

    override fun skipTo(sound: UInt, track: UInt) = with(sound) { skip(track) }

    override fun play(sound: UInt) = with(sound) {
        checkPlayable()
        if (!focus.take()) throw AudioError.Failed("A call or another app keeps the sound.")
        play()
    }

    override fun pause(sound: UInt) = with(sound) { pause() }

    override fun seekTo(sound: UInt, positionMs: Double) = with(sound) {
        checkPlayable()
        seekTo(positionMs)
    }

    override fun adjust(sound: UInt, options: PlaybackOptions) = with(sound) { adjust(options) }

    override fun status(sound: UInt): PlaybackStatus = with(sound) { status() }

    override fun unload(sound: UInt) = PlayerThread.run {
        val old = sounds.remove(sound) ?: return@run
        if (controls.shown === old) controls.hide()
        old.close()
        restIfSilent()
    }

    override fun setMode(mode: AudioMode) = PlayerThread.run {
        focus.setMode(mode, isPlaying)
        for (sound in sounds.values) sound.use(focus.attributes)
    }

    override fun showControls(sound: UInt, options: ControlOptions?) =
        with(sound) { controls.show(this, options) }

    override fun hideControls() = PlayerThread.run {
        controls.hide()
        restIfSilent()
    }

    private val isPlaying get() = sounds.values.any { it.status().playing }

    /** Lets other apps go on once no sound plays. */
    private fun restIfSilent() {
        if (!isPlaying) focus.release()
    }

    private fun focusChanged(change: Focus.Change) {
        for (sound in sounds.values) {
            when (change) {
                Focus.Change.ENDED -> sound.pause()
                Focus.Change.INTERRUPTED -> sound.interrupt()
                Focus.Change.MAY_RESUME -> if (sound.isInterrupted) sound.play()
            }
        }
        // The app may have paused or unloaded the sound that waited.
        restIfSilent()
    }

    private val events = object : LoadedSound.Events {
        override fun changed(sound: LoadedSound, status: PlaybackStatus, isTick: Boolean) {
            playback.send(status)
            if (!isTick) restIfSilent()
        }

        override fun failed(failure: PlaybackFailure) = failures.send(failure)
    }

    override fun playbackChanged(): Flow<PlaybackStatus> = playback.flow

    override fun playbackFailed(): Flow<PlaybackFailure> = failures.flow

    override fun javaScriptStopped() {
        // Only the JavaScript that is gone could ask for the file.
        takeRecorder()?.discard()
        takeListener()
        PlayerThread.run {
            reloads++
            sounds.keys.toList().forEach(::unload)
            setMode(AudioMode(null, null, null))
        }
    }
}
