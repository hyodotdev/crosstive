package io.github.hyodotdev.crosstive.audio

import android.Manifest
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.annotation.OptIn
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
        val seconds = options?.skipSeconds?.takeIf { it > 0 }
        val session = MediaSession.Builder(context, ControlledPlayer(sound.player, seconds))
            .setId("crosstive.audio")
            .apply { if (seconds != null) setMediaButtonPreferences(skipButtons(seconds)) }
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

    private fun launchIntent(): PendingIntent? =
        context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
            PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
        }

    private fun skipButtons(seconds: Double): List<CommandButton> {
        val (back, ahead) = when (seconds) {
            5.0 -> CommandButton.ICON_SKIP_BACK_5 to CommandButton.ICON_SKIP_FORWARD_5
            10.0 -> CommandButton.ICON_SKIP_BACK_10 to CommandButton.ICON_SKIP_FORWARD_10
            15.0 -> CommandButton.ICON_SKIP_BACK_15 to CommandButton.ICON_SKIP_FORWARD_15
            30.0 -> CommandButton.ICON_SKIP_BACK_30 to CommandButton.ICON_SKIP_FORWARD_30
            else -> CommandButton.ICON_SKIP_BACK to CommandButton.ICON_SKIP_FORWARD
        }
        return listOf(
            CommandButton.Builder(back)
                .setDisplayName("-${seconds.toInt()} s")
                .setPlayerCommand(Player.COMMAND_SEEK_BACK)
                .setSlots(CommandButton.SLOT_BACK)
                .build(),
            CommandButton.Builder(ahead)
                .setDisplayName("+${seconds.toInt()} s")
                .setPlayerCommand(Player.COMMAND_SEEK_FORWARD)
                .setSlots(CommandButton.SLOT_FORWARD)
                .build()
        )
    }

    /** What the controls do to the player: they ask for the device's sound first, and skip by seconds. */
    private inner class ControlledPlayer(player: Player, private val seconds: Double?) :
        ForwardingPlayer(player) {
        private val hidden = if (seconds == null) {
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
            if (mayPlay()) super.play()
        }

        override fun setPlayWhenReady(playWhenReady: Boolean) {
            if (!playWhenReady || mayPlay()) super.setPlayWhenReady(playWhenReady)
        }

        override fun getSeekBackIncrement() = skipMilliseconds

        override fun getSeekForwardIncrement() = skipMilliseconds

        override fun seekBack() = seekTo((currentPosition - skipMilliseconds).coerceAtLeast(0))

        override fun seekForward() {
            val end = duration.takeIf { it > 0 } ?: Long.MAX_VALUE
            seekTo((currentPosition + skipMilliseconds).coerceAtMost(end))
        }

        private val skipMilliseconds get() = ((seconds ?: 0.0) * 1000).toLong()
    }
}
