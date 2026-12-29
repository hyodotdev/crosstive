package io.github.hyodotdev.crosstive.videoplayer

import android.app.Activity
import android.app.Dialog
import android.app.PictureInPictureParams
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Rect
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Rational
import android.view.PixelCopy
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.annotation.OptIn
import androidx.annotation.RequiresApi
import androidx.core.app.OnPictureInPictureModeChangedProvider
import androidx.core.app.PictureInPictureModeChangedInfo
import androidx.core.util.Consumer
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.VideoSize
import androidx.media3.common.audio.AudioFocusRequestCompat
import androidx.media3.common.audio.AudioManagerCompat
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.facebook.react.bridge.ReactContext
import io.github.hyodotdev.crosstive.Crosstive
import java.lang.ref.WeakReference
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * A video played by Media3's `ExoPlayer` in its `PlayerView`. The player exists while the view is
 * in a window: leaving it releases the decoder, and coming back loads the video again where it was.
 */
@OptIn(UnstableApi::class)
class Video(context: Context) :
    FrameLayout(context),
    VideoSpec,
    Player.Listener,
    DefaultLifecycleObserver,
    AutoCloseable {
    override var events = VideoEvents()

    private val playerView = PlayerView(context).apply {
        useController = false
        setShutterBackgroundColor(Color.BLACK)
        setFullscreenButtonClickListener { full -> if (full) enterFullscreen() else exitFullscreen() }
    }
    private val poster = ImageView(context).apply { visibility = GONE }

    /** The last frame of a video that ended: an ended player draws nothing on a new surface. */
    private val lastFrame = ImageView(context).apply { visibility = GONE }
    private val surfaceListener = object : SurfaceHolder.Callback {
        override fun surfaceCreated(holder: SurfaceHolder) = Unit

        override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) = Unit

        override fun surfaceDestroyed(holder: SurfaceHolder) {
            // The copy may still be on its way.
            if (state == VideoState.ENDED) lastFrame.visibility = VISIBLE
        }
    }
    private val http = HeaderSource.Factory()
    private val main = Handler(Looper.getMainLooper())
    private val ticker = object : Runnable {
        override fun run() = tick()
    }
    private val pipListener = Consumer<PictureInPictureModeChangedInfo> {
        pictureInPictureChanged(it.isInPictureInPictureMode)
    }

    private var props: VideoProps? = null
    private var player: ExoPlayer? = null

    /** What the video did when its view left the window, for the player made when it comes back. */
    private var resume: Resume? = null

    /** The player was made again for an ended video, and did nothing new yet. */
    private var stillEnded = false

    /** The current source reached `STATE_READY` once. */
    private var ready = false
    private var loadSent = false

    /** A `seek` that came before the video could play. */
    private var pendingSeek: Double? = null

    /** A `seek` is on its way. */
    private var seeking = false
    private var state = VideoState.IDLE
    private var audio: Pair<VideoAudioMix, Boolean>? = null
    private var duck: AudioFocusRequestCompat? = null

    /** A call or another app paused a `duck` video, which goes on once it has the focus again. */
    private var pausedForFocus = false
    private var host: Activity? = null
    private var pausedForStop = false
    private var fullscreen: Dialog? = null
    private var pipRequested = false
    private var pipActive = false
    private var posterJob: Job? = null
    private var firstFrame = false
    private var tickMs = 0L
    private var autoPipSent: Boolean? = null

    /** Where events go: nowhere once the view left its window, for a while or for good. */
    private val emit: VideoEvents?
        get() = events.takeIf { isAttachedToWindow }

    init {
        setBackgroundColor(Color.BLACK)
        playerView.overlayFrameLayout?.addView(poster, LayoutParams(MATCH, MATCH))
        playerView.overlayFrameLayout?.addView(lastFrame, LayoutParams(MATCH, MATCH))
        (playerView.videoSurfaceView as? SurfaceView)?.holder?.addCallback(surfaceListener)
        addView(playerView, LayoutParams(MATCH, MATCH))
    }

    // Props

    override fun update(props: VideoProps) {
        val old = this.props
        this.props = props
        if (newSource(old, props)) {
            // What the last source did is forgotten, also while the view has no player.
            loadSent = false
            pendingSeek = null
            resume = null
        } else {
            resume = resume?.follow(old, props)
        }
        if (player == null) return
        apply(old, props)
    }

    private fun apply(old: VideoProps?, props: VideoProps) {
        val player = player ?: return
        val saved = resume
        resume = null
        val fresh = newSource(old, props)
        if (fresh) load(props, saved)
        if (old == null || old.poster != props.poster) showPoster(props.poster)
        player.volume = if (props.muted == true) 0f else (props.volume ?: 1.0).coerceIn(0.0, 1.0).toFloat()
        // A speed the user chose in the controls stays until `rate` or the source changes.
        if (fresh || old?.rate != props.rate) player.setPlaybackSpeed(saved?.speed ?: speed(props))
        player.repeatMode = if (props.repeats == true) Player.REPEAT_MODE_ONE else Player.REPEAT_MODE_OFF
        player.setWakeMode(if (props.playsInBackground == true) C.WAKE_MODE_NETWORK else C.WAKE_MODE_NONE)
        // The user's pause or play in the controls stays until `paused` or the source changes.
        if (fresh || old?.paused != props.paused) {
            if (pausedForFocus) dropDuck()
            val plays = saved?.plays ?: (props.paused != true)
            // `onStart` plays one that would start while the app is away.
            pausedForStop = plays && mustWait
            player.playWhenReady = plays && !mustWait
            // An ended player ignores `playWhenReady`, so playing again starts from the beginning.
            // The seek comes second: before `playWhenReady` it would report a pause.
            if (!fresh && plays && state == VideoState.ENDED) player.seekTo(0)
        }
        applyControls()
        applyFit(props.contentFit ?: VideoFit.CONTAIN)
        if (old != null && old.nowPlaying != props.nowPlaying) showDetails(props)
        applyAudio()
        refresh()
    }

    /** New details of the same source, which goes on playing. */
    private fun showDetails(props: VideoProps) {
        val player = player ?: return
        val item = player.currentMediaItem ?: return
        val shown = item.buildUpon().setMediaMetadata(metadata(props)).build()
        player.replaceMediaItem(player.currentMediaItemIndex, shown)
    }

    /** A video that [starts] takes the controls from another one. */
    private fun applyNowPlaying(starts: Boolean) {
        val player = player ?: return
        val details = props?.nowPlaying
        if (details == null || props?.playsInBackground != true) {
            Controls.hide(player)
        } else if (starts || Controls.has(player) || (player.isPlaying && Controls.isFree)) {
            Controls.show(player, details.skipMs)
        }
    }

    /** Loads the source; after the view came back to a window, the same one goes on where it was. */
    private fun load(props: VideoProps, saved: Resume?) {
        val player = player ?: return
        ready = false
        stillEnded = saved?.ended == true
        firstFrame = false
        seeking = false
        http.headers = props.headers.orEmpty()
        val source = props.source
        if (source == null) {
            // Stopping first keeps the emptied player idle instead of ended.
            player.stop()
            player.clearMediaItems()
            return
        }
        showPosterIfDue()
        val start = saved?.positionMs ?: props.startPositionMs?.let { it.toLong().coerceAtLeast(0) } ?: 0
        val item = MediaItem.Builder().setUri(Crosstive.uri(source, "raw")).setMediaMetadata(metadata(props))
        // Without a kind, Media3 tells the format from the URL and the content.
        when (props.kind) {
            VideoKind.HLS -> item.setMimeType(MimeTypes.APPLICATION_M3U8)
            VideoKind.DASH -> item.setMimeType(MimeTypes.APPLICATION_MPD)
            VideoKind.FILE, null -> Unit
        }
        player.setMediaItem(item.build(), start)
        player.prepare()
    }

    private fun applyControls() {
        val shown = fullscreen != null || (props?.controls == true && !pipActive)
        playerView.useController = shown
        if (!shown) playerView.hideController()
    }

    private fun applyFit(fit: VideoFit) {
        playerView.resizeMode = when (fit) {
            VideoFit.CONTAIN -> AspectRatioFrameLayout.RESIZE_MODE_FIT
            VideoFit.COVER -> AspectRatioFrameLayout.RESIZE_MODE_ZOOM
            VideoFit.FILL -> AspectRatioFrameLayout.RESIZE_MODE_FILL
        }
        poster.scaleType = when (fit) {
            VideoFit.CONTAIN -> ImageView.ScaleType.FIT_CENTER
            VideoFit.COVER -> ImageView.ScaleType.CENTER_CROP
            VideoFit.FILL -> ImageView.ScaleType.FIT_XY
        }
        lastFrame.scaleType = poster.scaleType
    }

    /**
     * `solo` lets ExoPlayer take audio focus, `mix` takes none, and `duck` asks for focus that
     * lets other apps go on quieter. A muted video takes no focus.
     */
    private fun applyAudio() {
        val player = player ?: return
        val props = props ?: return
        val next = (props.audioMix ?: VideoAudioMix.SOLO) to (props.muted == true)
        if (next != audio) {
            audio = next
            player.setAudioAttributes(ATTRIBUTES, next.first == VideoAudioMix.SOLO && !next.second)
        }
        val ducking = next.first == VideoAudioMix.DUCK && !next.second && player.isPlaying
        val manager = AudioManagerCompat.getAudioManager(context)
        if (ducking && (duck == null || pausedForFocus)) {
            // Playing again before the focus came back asks for it anew.
            dropDuck()
            duck = AudioFocusRequestCompat.Builder(AudioManagerCompat.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(ATTRIBUTES)
                .setOnAudioFocusChangeListener(::focusChanged)
                .build()
                .also { AudioManagerCompat.requestAudioFocus(manager, it) }
        } else if (!ducking && !pausedForFocus) {
            dropDuck()
        }
    }

    /** What ExoPlayer does itself for `solo`. */
    private fun focusChanged(change: Int) {
        val player = player ?: return
        when (change) {
            AudioManager.AUDIOFOCUS_GAIN -> {
                if (!pausedForFocus) return
                pausedForFocus = false
                pausedForStop = mustWait
                player.playWhenReady = !mustWait
                applyAudio()
            }

            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                if (!player.playWhenReady) return
                pausedForFocus = true
                player.playWhenReady = false
            }

            AudioManager.AUDIOFOCUS_LOSS -> {
                dropDuck()
                player.playWhenReady = false
            }
        }
    }

    private fun dropDuck() {
        pausedForFocus = false
        val request = duck ?: return
        duck = null
        AudioManagerCompat.abandonAudioFocusRequest(AudioManagerCompat.getAudioManager(context), request)
    }

    // Commands

    override fun seekTo(positionMs: Double) {
        val player = player
        if (player == null || !ready) {
            pendingSeek = positionMs
            return
        }
        seeking = true
        player.seekTo(positionMs.toLong().coerceAtLeast(0))
    }

    override fun enterFullscreen() {
        val activity = activity ?: return
        if (fullscreen != null || activity.isFinishing) return
        val dialog = Dialog(activity, android.R.style.Theme_Black_NoTitleBar_Fullscreen)
        detachPlayer()
        dialog.setContentView(playerView, LayoutParams(MATCH, MATCH))
        dialog.window?.let { window ->
            WindowCompat.enableEdgeToEdge(window)
            WindowCompat.getInsetsController(window, window.decorView).apply {
                systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                hide(WindowInsetsCompat.Type.systemBars())
            }
        }
        // Back and `exitFullscreen` both dismiss it.
        dialog.setOnDismissListener { leaveFullscreen(dialog) }
        fullscreen = dialog
        applyControls()
        playerView.setFullscreenButtonState(true)
        dialog.show()
        emit?.fullscreenChanged(VideoFullscreen(true))
    }

    override fun exitFullscreen() {
        fullscreen?.let(::leaveFullscreen)
    }

    /** Takes the picture out of [dialog] now, then closes it; its dismiss listener then finds nothing to do. */
    private fun leaveFullscreen(dialog: Dialog) {
        if (fullscreen !== dialog) return
        fullscreen = null
        restorePlayer()
        dialog.dismiss()
        playerView.setFullscreenButtonState(false)
        applyControls()
        emit?.fullscreenChanged(VideoFullscreen(false))
    }

    override fun enterPictureInPicture() {
        if (!ready || props?.pictureInPicture != true || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val activity = activity ?: return
        if (!activity.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)) return
        pipRequested = true
        // Fails when the app's activity does not declare `supportsPictureInPicture`.
        val params = pipParams(false)
        pipRequested = runCatching { activity.enterPictureInPictureMode(params) }.getOrDefault(false)
    }

    @RequiresApi(Build.VERSION_CODES.O)
    private fun pipParams(auto: Boolean): PictureInPictureParams {
        val size = player?.videoSize ?: VideoSize.UNKNOWN
        val known = size.width > 0 && size.height > 0
        val ratio = if (known) size.width * size.pixelWidthHeightRatio / size.height else 16f / 9
        val clamped = ratio.coerceIn(1 / 2.39f, 2.39f)
        val hint = Rect().also { playerView.getGlobalVisibleRect(it) }
        return PictureInPictureParams.Builder()
            .setAspectRatio(Rational((clamped * 10000).toInt(), 10000))
            .setSourceRectHint(hint)
            .apply { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setAutoEnterEnabled(auto) }
            .build()
    }

    /** From Android 12 the system starts Picture in Picture itself when the user leaves the app while this plays. */
    private fun updateAutoPip() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val activity = host ?: return
        val wanted = props?.pictureInPicture == true && player?.isPlaying == true
        if (wanted == autoPipSent) return
        autoPipSent = wanted
        val owner = autoPip?.get()
        if (wanted) {
            autoPip = WeakReference(this)
        } else if (owner === this) {
            autoPip = null
        } else {
            return
        }
        runCatching { activity.setPictureInPictureParams(pipParams(wanted)) }
    }

    private fun pictureInPictureChanged(inPip: Boolean) {
        if (inPip && !pipActive && (pipRequested || autoPip?.get() === this)) {
            if (content == null) return
            pipActive = true
            val dialog = fullscreen
            if (dialog != null) leaveFullscreen(dialog) else restorePlayer()
            applyControls()
            emit?.pictureInPictureChanged(VideoPictureInPicture(true))
        } else if (!inPip && pipActive) {
            pipActive = false
            pipRequested = false
            if (fullscreen == null) restorePlayer()
            applyControls()
            // Closing the small window stops the activity: the sound stops with it, as `onStop` does.
            val player = player
            if (mustWait && player?.playWhenReady == true) {
                // Returning to the app resumes it, as after any other stop.
                pausedForStop = true
                player.playWhenReady = false
            }
            emit?.pictureInPictureChanged(VideoPictureInPicture(false))
            // The view left its screen while the small window showed.
            if (!isAttachedToWindow) leaveWindow()
        }
    }

    private val content: ViewGroup?
        get() = host?.findViewById(android.R.id.content)

    private fun detachPlayer() {
        (playerView.parent as? ViewGroup)?.removeView(playerView)
    }

    /** Puts the picture in the activity's content while Picture in Picture shows it, otherwise in this view. */
    private fun restorePlayer() {
        detachPlayer()
        val root = content?.takeIf { pipActive }
        if (root != null) {
            root.addView(playerView, LayoutParams(MATCH, MATCH))
        } else {
            addView(playerView, 0, LayoutParams(MATCH, MATCH))
        }
    }

    // Player events

    override fun onPlaybackStateChanged(playbackState: Int) {
        val player = player ?: return
        val ended = playbackState == Player.STATE_ENDED && player.mediaItemCount > 0
        // A video loaded at its end may end without `STATE_READY`.
        val canPlay = playbackState == Player.STATE_READY || ended
        // The player loads after a seek, so of several quick ones only the last gets here.
        if (canPlay && seeking) {
            seeking = false
            emit?.seeked(VideoPosition(player.currentPosition.toDouble()))
        }
        if (canPlay && !ready) {
            ready = true
            pendingSeek?.let {
                pendingSeek = null
                seekTo(it)
            }
        }
        if (ended) {
            // This end was reported before the view left its window.
            if (stillEnded) {
                stillEnded = false
            } else {
                emit?.ended(VideoPosition(player.currentPosition.toDouble()))
            }
        }
        sendLoad()
        refresh()
    }

    override fun onIsPlayingChanged(isPlaying: Boolean) = refresh()

    override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
        // The user plays an ended video again, whose new player waits just before the end.
        if (playWhenReady && stillEnded && ready) player?.seekTo(0)
        refresh()
    }

    override fun onVideoSizeChanged(videoSize: VideoSize) {
        sendLoad()
        autoPipSent = null
        updateAutoPip()
    }

    override fun onRenderedFirstFrame() {
        firstFrame = true
        showPosterIfDue()
    }

    override fun onPositionDiscontinuity(
        oldPosition: Player.PositionInfo,
        newPosition: Player.PositionInfo,
        reason: Int
    ) {
        // Loading may correct the position, which leaves the end only for a moment.
        if (stillEnded && reason != Player.DISCONTINUITY_REASON_INTERNAL) {
            stillEnded = false
            refresh()
        }
    }

    override fun onPlayerError(error: PlaybackException) {
        emit?.failed(VideoFailure(error.message ?: error.errorCodeName))
        refresh()
    }

    /** Sends `loaded` once the video is ready and its size is known, or it has no picture. */
    private fun sendLoad() {
        val player = player ?: return
        if (loadSent || !ready) return
        val size = player.videoSize
        val sized = size.width > 0 && size.height > 0
        if (!sized && player.currentTracks.isTypeSupported(C.TRACK_TYPE_VIDEO)) return
        loadSent = true
        val live = player.isCurrentMediaItemLive
        emit?.loaded(
            VideoLoad(
                durationMs = length(player),
                width = if (sized) (size.width * size.pixelWidthHeightRatio).toInt().toUInt() else 0u,
                height = if (sized) size.height.toUInt() else 0u,
                live = live
            )
        )
    }

    /** Follows what the player does: the state, the ticker, the screen, focus and Picture in Picture. */
    private fun refresh() {
        val player = player
        val next = when {
            player == null || player.mediaItemCount == 0 -> VideoState.IDLE
            player.playbackState == Player.STATE_IDLE -> VideoState.IDLE
            stillEnded || player.playbackState == Player.STATE_ENDED -> VideoState.ENDED
            !ready -> VideoState.IDLE
            player.isPlaying -> VideoState.PLAYING
            player.playbackState == Player.STATE_BUFFERING && player.playWhenReady -> VideoState.BUFFERING
            else -> VideoState.PAUSED
        }
        // A video that waits for more to load goes on afterwards, which is no start.
        val starts = next in STARTED && state !in STARTED
        if (next != state) {
            state = next
            if (next == VideoState.ENDED) keepLastFrame() else dropLastFrame()
            emit?.stateChanged(VideoStateChange(next))
        }
        val playing = player?.isPlaying == true
        playerView.keepScreenOn = playing && props?.keepsAwake != false
        val interval = if (playing) (props?.progressIntervalMs ?: 250u).toLong() else 0L
        if (interval != tickMs) {
            main.removeCallbacks(ticker)
            tickMs = interval
            if (interval > 0) main.postDelayed(ticker, interval)
        }
        applyAudio()
        updateAutoPip()
        applyNowPlaying(starts)
    }

    private fun keepLastFrame() {
        val surface = playerView.videoSurfaceView as? SurfaceView ?: return
        if (surface.width == 0 || surface.height == 0 || !surface.holder.surface.isValid) return
        val bitmap = Bitmap.createBitmap(surface.width, surface.height, Bitmap.Config.ARGB_8888)
        // A protected video cannot be copied, and stays black.
        PixelCopy.request(surface, bitmap, { result ->
            if (result == PixelCopy.SUCCESS && state == VideoState.ENDED) lastFrame.setImageBitmap(bitmap)
        }, main)
    }

    private fun dropLastFrame() {
        lastFrame.visibility = GONE
        lastFrame.setImageDrawable(null)
    }

    private fun tick() {
        val player = player ?: return
        if (!player.isPlaying || tickMs == 0L) return
        val live = player.isCurrentMediaItemLive
        emit?.progressed(
            VideoProgress(
                positionMs = player.currentPosition.toDouble(),
                bufferedMs = player.bufferedPosition.toDouble(),
                durationMs = length(player)
            )
        )
        main.postDelayed(ticker, tickMs)
    }

    // Poster

    private fun showPoster(uri: String?) {
        posterJob?.cancel()
        poster.setImageDrawable(null)
        poster.visibility = GONE
        if (uri == null) return
        posterJob = Crosstive.scope.launch {
            val bitmap = runCatching { decode(uri) }.getOrNull() ?: return@launch
            withContext(Dispatchers.Main) {
                if (props?.poster != uri) return@withContext
                poster.setImageBitmap(bitmap)
                showPosterIfDue()
            }
        }
    }

    private fun showPosterIfDue() {
        poster.visibility = if (poster.drawable != null && !firstFrame) VISIBLE else GONE
    }

    /** Reads a picture of the app or from an `https://` URI, scaled down to at most [POSTER_SIZE] pixels. */
    private fun decode(uri: String): Bitmap? {
        val parsed = Crosstive.uri(uri, "drawable")
        val stream = if (parsed.scheme == "http" || parsed.scheme == "https") {
            val connection = URL(uri).openConnection()
            connection.connectTimeout = POSTER_TIMEOUT_MS
            connection.readTimeout = POSTER_TIMEOUT_MS
            connection.getInputStream()
        } else {
            context.contentResolver.openInputStream(parsed) ?: return null
        }
        val bytes = stream.use { it.readBytes() }
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / (sample * 2) >= POSTER_SIZE) sample *= 2
        val options = BitmapFactory.Options().apply { inSampleSize = sample }
        return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    }

    // Window and activity

    private val activity: Activity?
        get() = (context as? ReactContext)?.currentActivity ?: Crosstive.currentActivity

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (host == null) {
            val activity = activity
            host = activity
            (activity as? LifecycleOwner)?.lifecycle?.addObserver(this)
            (activity as? OnPictureInPictureModeChangedProvider)
                ?.addOnPictureInPictureModeChangedListener(pipListener)
        }
        if (player != null) return
        val dataSource = DefaultDataSource.Factory(context, http)
        player = ExoPlayer.Builder(context)
            .setMediaSourceFactory(DefaultMediaSourceFactory(dataSource))
            // Unplugged headphones pause the video, as AVPlayer does.
            .setHandleAudioBecomingNoisy(true)
            .build()
            .also {
                it.addListener(this)
                playerView.player = it
            }
        audio = null
        props?.let { apply(null, it) }
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        // Picture in Picture shows the player outside this view, which may leave its screen.
        if (!pipActive) leaveWindow()
    }

    /** The component is gone, and the small window with it. */
    override fun close() {
        if (pipActive) {
            pipActive = false
            pipRequested = false
            detachPlayer()
            // The small window is the whole activity, which closes it by going to the back.
            host?.moveTaskToBack(true)
        }
        leaveWindow()
    }

    private fun leaveWindow() {
        fullscreen?.let(::leaveFullscreen)
        (host as? LifecycleOwner)?.lifecycle?.removeObserver(this)
        (host as? OnPictureInPictureModeChangedProvider)
            ?.removeOnPictureInPictureModeChangedListener(pipListener)
        release()
        host = null
    }

    /** Whether the app is away and the video may not play there. */
    private val mustWait: Boolean
        get() = !pipActive &&
            props?.playsInBackground != true &&
            (host as? LifecycleOwner)?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.STARTED) == false

    override fun onStop(owner: LifecycleOwner) {
        val player = player ?: return
        if (props?.playsInBackground == true || pipActive || !player.playWhenReady) return
        pausedForStop = true
        player.playWhenReady = false
    }

    override fun onStart(owner: LifecycleOwner) {
        // A change of `paused` or the source meanwhile decided this again.
        if (!pausedForStop) return
        pausedForStop = false
        player?.playWhenReady = true
    }

    /** Frees the player. Nothing it did is reported after this. */
    private fun release() {
        val player = player ?: return
        val ended = state == VideoState.ENDED
        resume = if (player.mediaItemCount > 0) {
            Resume(
                positionMs = player.currentPosition,
                plays = player.playWhenReady || pausedForStop || pausedForFocus,
                speed = player.playbackParameters.speed,
                ended = ended
            )
        } else {
            null
        }
        pausedForStop = false
        main.removeCallbacks(ticker)
        tickMs = 0
        autoPipSent = null
        posterJob?.cancel()
        if (autoPip?.get() === this) autoPip = null
        Controls.hide(player)
        player.removeListener(this)
        playerView.player = null
        player.release()
        this.player = null
        dropDuck()
        playerView.keepScreenOn = false
        ready = false
        // An ended video is still ended when the view comes back, and shows its last frame.
        if (ended) return
        state = VideoState.IDLE
        dropLastFrame()
    }

    /** What a video did when its view left the window. */
    private data class Resume(
        val positionMs: Long,
        val plays: Boolean,
        val speed: Float,
        val ended: Boolean
    ) {
        /** Props that change while the view is away win over what the user chose. */
        fun follow(old: VideoProps?, props: VideoProps): Resume {
            val next = if (old?.rate != props.rate) copy(speed = speed(props)) else this
            val plays = props.paused != true
            return when {
                old?.paused == props.paused -> next

                // Playing an ended video starts it from the beginning.
                plays && ended -> next.copy(positionMs = 0, plays = true, ended = false)

                else -> next.copy(plays = plays)
            }
        }
    }

    private companion object {
        const val MATCH = LayoutParams.MATCH_PARENT
        const val POSTER_SIZE = 2048
        const val POSTER_TIMEOUT_MS = 30_000
        val STARTED = setOf(VideoState.PLAYING, VideoState.BUFFERING)

        val ATTRIBUTES: AudioAttributes = AudioAttributes.Builder()
            .setUsage(C.USAGE_MEDIA)
            .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
            .build()

        /** The video that asked the system to start Picture in Picture when the user leaves the app. */
        var autoPip: WeakReference<Video>? = null

        fun metadata(props: VideoProps): MediaMetadata = MediaMetadata.Builder()
            .setTitle(props.nowPlaying?.title)
            .setArtist(props.nowPlaying?.artist)
            .setAlbumTitle(props.nowPlaying?.album)
            .setArtworkUri(props.nowPlaying?.artwork?.let { Crosstive.uri(it, "drawable") })
            .build()

        fun newSource(old: VideoProps?, props: VideoProps) = old == null ||
            old.source != props.source ||
            old.headers != props.headers ||
            old.kind != props.kind

        /** `rate` when it is a speed, otherwise normal speed. */
        fun speed(props: VideoProps): Float = (props.rate?.takeIf { it > 0 } ?: 1.0).toFloat()

        /** `null` for a live stream. */
        fun length(player: Player) = player.duration.toDouble().takeUnless {
            player.isCurrentMediaItemLive || player.duration == C.TIME_UNSET
        }
    }
}
