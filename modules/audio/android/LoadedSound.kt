package io.github.hyodotdev.crosstive.audio

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.HandlerThread
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import java.util.concurrent.FutureTask
import kotlinx.coroutines.CompletableDeferred

/**
 * The thread of every player. A call from JavaScript waits for it, which is safe because it never
 * waits for JavaScript itself.
 */
internal object PlayerThread {
    private val thread = HandlerThread("crosstive-audio").apply { start() }
    val looper = thread.looper
    val handler = Handler(looper)

    fun <T> run(work: () -> T): T {
        if (looper.isCurrentThread) return work()
        val task = FutureTask(work)
        handler.post(task)
        return try {
            task.get()
        } catch (error: java.util.concurrent.ExecutionException) {
            throw error.cause ?: error
        }
    }
}

/** A loaded sound: its tracks, and the player that has them. Used on [PlayerThread] only. */
@OptIn(UnstableApi::class)
internal class LoadedSound(context: Context, val id: UInt, tracks: List<Track>, private val events: Events) :
    Player.Listener {
    /** Where a sound tells what happens to it. */
    interface Events {
        fun changed(sound: LoadedSound, status: PlaybackStatus, isTick: Boolean)

        fun failed(failure: PlaybackFailure)
    }

    private val ready = CompletableDeferred<String?>()
    private var failure: String? = null
    private var last: PlaybackStatus? = null

    /** A call paused the sound, which goes on after it. */
    var isInterrupted = false
        private set

    val player: ExoPlayer = ExoPlayer.Builder(context)
        .setLooper(PlayerThread.looper)
        // Headphones that are pulled out do not make the sound go on loud.
        .setHandleAudioBecomingNoisy(true)
        .setWakeMode(C.WAKE_MODE_NETWORK)
        .build()

    init {
        player.setMediaItems(tracks.map { it.item(context) })
        player.addListener(this)
        player.prepare()
    }

    /** A release build names a file bundled with the app by its resource, as React Native does. */
    private fun source(context: Context, uri: String, kind: String): Uri = Uri.parse(uri).takeIf {
        it.scheme != null
    } ?: Uri.parse("android.resource://${context.packageName}/$kind/$uri")

    private fun Track.item(context: Context): MediaItem = MediaItem.Builder()
        .setUri(source(context, uri, "raw"))
        .setMediaMetadata(
            MediaMetadata.Builder()
                .setTitle(title ?: context.applicationInfo.loadLabel(context.packageManager))
                .setArtist(artist)
                .setAlbumTitle(album)
                .setArtworkUri(artwork?.let { source(context, it, "drawable") })
                .build()
        )
        .build()

    /** Returns once the first track can play, or why it cannot. */
    suspend fun open(): String? = ready.await()

    fun checkPlayable() {
        failure?.let { throw AudioError.Failed(it) }
    }

    fun use(attributes: AudioAttributes) = player.setAudioAttributes(attributes, false)

    fun play() {
        isInterrupted = false
        if (player.playbackState == Player.STATE_ENDED) player.seekTo(0, 0)
        player.play()
        report()
    }

    fun pause() {
        isInterrupted = false
        player.pause()
        report()
    }

    fun interrupt() {
        if (!status().playing) return
        isInterrupted = true
        player.pause()
    }

    fun seek(seconds: Double) {
        val position = if (seconds.isFinite()) seconds.coerceAtLeast(0.0) else 0.0
        player.seekTo((position * 1000).toLong())
        // The player stops for good at its end, and would play on by itself after a seek.
        if (last?.finished == true) player.pause()
        report()
    }

    fun skip(track: UInt) {
        if (track.toInt() !in 0 until player.mediaItemCount) throw AudioError.NoSuchTrack()
        val isPlaying = status().playing
        failure = null
        player.seekTo(track.toInt(), 0)
        player.prepare()
        player.playWhenReady = isPlaying
        report()
    }

    fun add(context: Context, tracks: List<Track>, position: UInt?) {
        val at = position?.toInt() ?: player.mediaItemCount
        if (at !in 0..player.mediaItemCount) throw AudioError.NoSuchTrack()
        player.addMediaItems(at, tracks.map { it.item(context) })
        report()
    }

    fun remove(track: UInt) {
        if (track.toInt() !in 0 until player.mediaItemCount) throw AudioError.NoSuchTrack()
        if (player.mediaItemCount == 1) return
        // The player would end after its last track, not go on with one before.
        if (track.toInt() == player.currentMediaItemIndex) failure = null
        player.removeMediaItem(track.toInt())
        report()
    }

    fun adjust(options: PlaybackOptions) {
        options.volume?.takeIf { it.isFinite() }?.let { player.volume = it.coerceIn(0.0, 1.0).toFloat() }
        options.rate?.takeIf { it.isFinite() }?.let {
            player.setPlaybackSpeed(it.coerceIn(0.25, 4.0).toFloat())
        }
        options.repeats?.let {
            player.repeatMode = when (it) {
                Repeat.OFF -> Player.REPEAT_MODE_OFF
                Repeat.TRACK -> Player.REPEAT_MODE_ONE
                Repeat.ALL -> Player.REPEAT_MODE_ALL
            }
        }
    }

    fun close() {
        PlayerThread.handler.removeCallbacks(tick)
        player.release()
    }

    fun status(): PlaybackStatus {
        val state = player.playbackState
        val finished = state == Player.STATE_ENDED
        // A live stream has no length.
        val duration = if (player.isCurrentMediaItemLive || player.duration == C.TIME_UNSET) {
            0.0
        } else {
            player.duration / 1000.0
        }
        val playing = player.playWhenReady && !finished && failure == null
        return PlaybackStatus(
            sound = id,
            track = player.currentMediaItemIndex.toUInt(),
            position = if (finished) duration else player.currentPosition / 1000.0,
            duration = duration,
            playing = playing,
            waiting = playing && state == Player.STATE_BUFFERING,
            finished = finished
        )
    }

    /** Four times a second while the sound plays. */
    private val tick = object : Runnable {
        override fun run() {
            if (!player.isPlaying) return
            report(isTick = true)
            PlayerThread.handler.postDelayed(this, 250)
        }
    }

    /** Tells the status when more than the position changed, or at a tick. */
    private fun report(isTick: Boolean = false) {
        if (!ready.isCompleted) return
        val status = status()
        val isNew = status.copy(position = 0.0) != last?.copy(position = 0.0)
        last = status
        if (isNew || isTick) events.changed(this, status, isTick && !isNew)
    }

    override fun onEvents(player: Player, events: Player.Events) {
        if (player.playbackState == Player.STATE_READY) ready.complete(null)
        report()
        if (events.contains(Player.EVENT_IS_PLAYING_CHANGED) && player.isPlaying) {
            PlayerThread.handler.removeCallbacks(tick)
            PlayerThread.handler.postDelayed(tick, 250)
        }
    }

    override fun onPlayerError(error: PlaybackException) {
        val message = "${error.errorCodeName}: ${error.cause?.message ?: error.message}"
        if (ready.complete(message)) return
        failure = message
        player.pause()
        report()
        events.failed(PlaybackFailure(id, message))
    }
}
