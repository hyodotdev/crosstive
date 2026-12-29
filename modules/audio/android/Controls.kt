package io.github.hyodotdev.crosstive.audio

import android.Manifest
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.CommandButton
import androidx.media3.session.DefaultMediaNotificationProvider
import androidx.media3.session.MediaController
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import io.github.hyodotdev.crosstive.Crosstive
import java.text.DecimalFormat

/** Keeps the app and its sound alive in the background while the controls show. */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {
    override fun onCreate() {
        super.onCreate()
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider(this).apply { setSmallIcon(Crosstive.notificationIcon) }
        )
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    // An app that the user swiped away is silent, as on iOS.
    override fun onTaskRemoved(rootIntent: Intent?) = pauseAllPlayersAndStopSelf()

    companion object {
        @Volatile
        internal var session: MediaSession? = null
    }
}

/** The controls of the system for one sound at a time. Used on [PlayerThread] only. */
@OptIn(UnstableApi::class)
internal class Controls(private val context: Context, private val mayPlay: () -> Boolean) {
    var shown: LoadedSound? = null
        private set
    private var service: ListenableFuture<MediaController>? = null

    fun show(sound: LoadedSound, options: ControlOptions?) {
        requirePermission()
        hide()
        shown = sound
        val skipMs = options?.skipMs?.takeIf { it > 0 }
        val session = MediaSession.Builder(context, ControlledPlayer(sound, skipMs))
            .setId("crosstive.audio")
            .apply { if (skipMs != null) setMediaButtonPreferences(skipButtons(skipMs)) }
            .apply { launchIntent()?.let(::setSessionActivity) }
            .build()
        PlaybackService.session = session
        // The service shows the controls of the sessions that somebody asked it for.
        val token = SessionToken(context, ComponentName(context, PlaybackService::class.java))
        service = MediaController.Builder(context, token)
            .setApplicationLooper(PlayerThread.looper)
            .buildAsync()
    }

    fun hide() {
        shown = null
        service?.let(MediaController::releaseFuture)
        service = null
        PlaybackService.session?.release()
        PlaybackService.session = null
    }

    /** Android ends an app whose service lacks it. */
    private fun requirePermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return
        val permission = Manifest.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK
        if (context.checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
            throw AudioError.Failed("Add $permission to android.permissions in crosstive.json.")
        }
    }

    private fun launchIntent(): PendingIntent? = Crosstive.launchIntent()?.let {
        PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
    }

    private fun skipButtons(skipMs: Double): List<CommandButton> {
        val seconds = DecimalFormat("0.#").format(skipMs / 1000)
        val (back, ahead) = when (skipMs) {
            5_000.0 -> CommandButton.ICON_SKIP_BACK_5 to CommandButton.ICON_SKIP_FORWARD_5
            10_000.0 -> CommandButton.ICON_SKIP_BACK_10 to CommandButton.ICON_SKIP_FORWARD_10
            15_000.0 -> CommandButton.ICON_SKIP_BACK_15 to CommandButton.ICON_SKIP_FORWARD_15
            30_000.0 -> CommandButton.ICON_SKIP_BACK_30 to CommandButton.ICON_SKIP_FORWARD_30
            else -> CommandButton.ICON_SKIP_BACK to CommandButton.ICON_SKIP_FORWARD
        }
        return listOf(
            CommandButton.Builder(back)
                .setDisplayName("-$seconds s")
                .setPlayerCommand(Player.COMMAND_SEEK_BACK)
                .setSlots(CommandButton.SLOT_BACK)
                .build(),
            CommandButton.Builder(ahead)
                .setDisplayName("+$seconds s")
                .setPlayerCommand(Player.COMMAND_SEEK_FORWARD)
                .setSlots(CommandButton.SLOT_FORWARD)
                .build()
        )
    }

    /** The player as the controls see it. What they do goes through the sound, which keeps its own state. */
    private inner class ControlledPlayer(private val sound: LoadedSound, private val skipMs: Double?) :
        ForwardingPlayer(sound.player) {
        // With the first two, a play button starts a sound that failed, and one that ended at its last track.
        private val hidden = listOf(COMMAND_PREPARE, COMMAND_SEEK_TO_DEFAULT_POSITION) +
            if (skipMs == null) {
                listOf(COMMAND_SEEK_BACK, COMMAND_SEEK_FORWARD)
            } else {
                listOf(
                    COMMAND_SEEK_TO_NEXT,
                    COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
                    COMMAND_SEEK_TO_PREVIOUS,
                    COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM
                )
            }

        override fun getAvailableCommands(): Player.Commands =
            super.getAvailableCommands().buildUpon().removeAll(*hidden.toIntArray()).build()

        override fun isCommandAvailable(command: Int) = availableCommands.contains(command)

        override fun play() {
            if (sound.isPlayable && mayPlay()) sound.play()
        }

        override fun pause() = sound.pause()

        override fun stop() = sound.pause()

        // The service pauses on the main thread when the user swipes the app away.
        override fun setPlayWhenReady(playWhenReady: Boolean) =
            PlayerThread.run { if (playWhenReady) play() else pause() }

        override fun seekTo(positionMs: Long) = sound.seekTo(positionMs.toDouble())

        override fun seekTo(mediaItemIndex: Int, positionMs: Long) {
            if (mediaItemIndex != currentMediaItemIndex) seekToDefaultPosition(mediaItemIndex)
            if (positionMs != C.TIME_UNSET) seekTo(positionMs)
        }

        override fun seekToDefaultPosition(mediaItemIndex: Int) {
            if (mediaItemIndex in 0 until mediaItemCount) sound.skip(mediaItemIndex.toUInt())
        }

        override fun seekToNext() = sound.skipToNext()

        override fun seekToNextMediaItem() = sound.skipToNext()

        override fun seekToPrevious() = sound.skipToPrevious()

        override fun seekToPreviousMediaItem() = sound.skipToPrevious()

        override fun getSeekBackIncrement() = skipMilliseconds

        override fun getSeekForwardIncrement() = skipMilliseconds

        override fun seekBack() = seekTo((currentPosition - skipMilliseconds).coerceAtLeast(0))

        override fun seekForward() {
            val end = duration.takeIf { it > 0 } ?: Long.MAX_VALUE
            seekTo((currentPosition + skipMilliseconds).coerceAtMost(end))
        }

        private val skipMilliseconds get() = (skipMs ?: 0.0).toLong()
    }
}
