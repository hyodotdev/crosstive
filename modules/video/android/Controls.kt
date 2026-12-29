package io.github.hyodotdev.crosstive.videoplayer

import android.Manifest
import android.app.PendingIntent
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Looper
import android.util.Log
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
import java.text.DecimalFormat

/** Keeps the app and its video alive in the background while the controls show. */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {
    override fun onCreate() {
        super.onCreate()
        setMediaNotificationProvider(
            DefaultMediaNotificationProvider(this).apply { setSmallIcon(Crosstive.notificationIcon) }
        )
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = Controls.session

    // An app that the user swiped away is silent, as on iOS.
    override fun onTaskRemoved(rootIntent: Intent?) = pauseAllPlayersAndStopSelf()
}

/** The system's controls, for the video that started last. Used on the main thread only. */
@OptIn(UnstableApi::class)
internal object Controls {
    private const val PERMISSION = Manifest.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK

    var session: MediaSession? = null
        private set
    private var player: Player? = null
    private var skipMs: Double? = null
    private var service: ListenableFuture<MediaController>? = null

    /** No video has the controls. */
    val isFree get() = player == null

    fun has(player: Player) = player === this.player

    fun show(player: Player, skipMs: Double?) {
        if (player === this.player && skipMs == this.skipMs) return
        val context = Crosstive.applicationContext
        if (!mayRunService(context)) return
        this.player?.let(::hide)
        this.player = player
        this.skipMs = skipMs
        val skip = skipMs?.takeIf { it > 0 }
        session = MediaSession.Builder(context, ControlledPlayer(player, skip))
            .setId("crosstive.video")
            .apply { if (skip != null) setMediaButtonPreferences(skipButtons(skip)) }
            .apply { launchIntent(context)?.let(::setSessionActivity) }
            .build()
        // The service shows the controls of the sessions that somebody asked it for.
        val token = SessionToken(context, ComponentName(context, PlaybackService::class.java))
        service = MediaController.Builder(context, token)
            .setApplicationLooper(Looper.getMainLooper())
            .buildAsync()
    }

    /** Does nothing when another video has the controls. */
    fun hide(player: Player) {
        if (player !== this.player) return
        this.player = null
        service?.let(MediaController::releaseFuture)
        service = null
        session?.release()
        session = null
    }

    /** Android ends an app whose service lacks the permission. */
    private fun mayRunService(context: Context): Boolean {
        val may = Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE ||
            context.checkSelfPermission(PERMISSION) == PackageManager.PERMISSION_GRANTED
        if (!may) {
            Log.e(
                "Crosstive",
                "`nowPlaying` needs $PERMISSION in android.permissions of crosstive.json."
            )
        }
        return may
    }

    private fun launchIntent(context: Context): PendingIntent? = Crosstive.launchIntent()?.let {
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

    /** The player as the controls see it: it skips by a time, and has no other video before or after. */
    private class ControlledPlayer(player: Player, skipMs: Double?) : ForwardingPlayer(player) {
        private val skipMilliseconds = (skipMs ?: 0.0).toLong()
        private val hidden = listOf(
            COMMAND_SEEK_TO_NEXT,
            COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
            COMMAND_SEEK_TO_PREVIOUS,
            COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM
        ) + if (skipMs == null) listOf(COMMAND_SEEK_BACK, COMMAND_SEEK_FORWARD) else emptyList()

        override fun getAvailableCommands(): Player.Commands =
            super.getAvailableCommands().buildUpon().removeAll(*hidden.toIntArray()).build()

        override fun isCommandAvailable(command: Int) = availableCommands.contains(command)

        override fun getSeekBackIncrement() = skipMilliseconds

        override fun getSeekForwardIncrement() = skipMilliseconds

        override fun seekBack() = seekTo((currentPosition - skipMilliseconds).coerceAtLeast(0))

        override fun seekForward() {
            val end = duration.takeIf { it > 0 } ?: Long.MAX_VALUE
            seekTo((currentPosition + skipMilliseconds).coerceAtMost(end))
        }
    }
}
