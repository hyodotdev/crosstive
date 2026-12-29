package io.github.hyodotdev.crosstive.livephotos

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.SurfaceTexture
import android.media.MediaPlayer
import android.net.Uri
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.Surface
import android.view.TextureView
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.widget.FrameLayout
import android.widget.ImageView
import androidx.exifinterface.media.ExifInterface
import io.github.hyodotdev.crosstive.Crosstive
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import kotlin.math.max
import kotlin.math.min
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * A photo over a video. A press shows the video and plays it once. The player exists only while it
 * plays, so a list of photos holds no decoders.
 */
@SuppressLint("ViewConstructor")
class LivePhotoView(context: Context) :
    FrameLayout(context),
    LivePhotoViewSpec,
    TextureView.SurfaceTextureListener,
    AutoCloseable {
    override var events = LivePhotoViewEvents()

    private val video = TextureView(context).apply { alpha = 0f }
    private val photo = ImageView(context)
    private var props: LivePhotoViewProps? = null
    private var loading: Job? = null
    private var player: MediaPlayer? = null

    /** Whether both files are there. */
    private var isReady = false

    /** Whether [LivePhotoViewEvents.started] was sent without its end. */
    private var isPlaying = false

    private val gestures = GestureDetector(
        context,
        object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(event: MotionEvent) = true

            override fun onLongPress(event: MotionEvent) {
                // A list around the view must not scroll now.
                parent?.requestDisallowInterceptTouchEvent(true)
                play()
            }
        }
    )

    init {
        video.surfaceTextureListener = this
        addView(video, LayoutParams(MATCH_PARENT, MATCH_PARENT))
        addView(photo, LayoutParams(MATCH_PARENT, MATCH_PARENT))
        clipChildren = true
    }

    override fun update(props: LivePhotoViewProps) {
        val old = this.props
        this.props = props
        photo.scaleType = when (props.contentFit) {
            LivePhotoFit.COVER -> ImageView.ScaleType.CENTER_CROP
            else -> ImageView.ScaleType.FIT_CENTER
        }
        player?.let(::shape)
        applySound()
        if (old?.photoUri != props.photoUri || old.videoUri != props.videoUri) load(props)
    }

    override fun play() {
        val props = props
        if (props == null || !isReady || player != null) return
        val texture = video.surfaceTexture ?: return
        val player = MediaPlayer()
        this.player = player
        try {
            player.setDataSource(context, Crosstive.uri(props.videoUri, "raw"))
        } catch (error: IOException) {
            return broken(LivePhotoFailureReason.NOT_FOUND)
        }
        val surface = Surface(texture)
        player.setSurface(surface)
        surface.release()
        applySound()
        player.setOnVideoSizeChangedListener { it, _, _ -> shape(it) }
        player.setOnPreparedListener {
            shape(it)
            it.start()
            isPlaying = true
            events.started()
        }
        player.setOnInfoListener { _, what, _ ->
            if (what == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) {
                video.alpha = 1f
                photo.animate().alpha(0f).setDuration(FADE)
            }
            false
        }
        player.setOnCompletionListener { stop() }
        player.setOnErrorListener { _, _, _ ->
            broken(LivePhotoFailureReason.UNREADABLE)
            true
        }
        player.prepareAsync()
    }

    override fun stop() {
        val ended = player ?: return
        player = null
        photo.animate().alpha(1f).setDuration(FADE).withEndAction {
            if (player == null) video.alpha = 0f
        }
        // The last frame stays below the photo until it is back.
        ended.release()
        if (isPlaying) {
            isPlaying = false
            events.ended()
        }
    }

    private fun broken(reason: LivePhotoFailureReason) {
        stop()
        isReady = false
        events.failed(LivePhotoFailure(reason))
    }

    private fun applySound() {
        val volume = if (props?.muted == true) 0f else 1f
        player?.setVolume(volume, volume)
    }

    /** Gives the video the place of the photo. */
    private fun shape(player: MediaPlayer) {
        val (width, height) = player.videoWidth.toFloat() to player.videoHeight.toFloat()
        val (across, down) = this.width.toFloat() to this.height.toFloat()
        if (width == 0f || height == 0f || across == 0f || down == 0f) return
        val scale = when (props?.contentFit) {
            LivePhotoFit.COVER -> max(across / width, down / height)
            else -> min(across / width, down / height)
        }
        val matrix = Matrix()
        matrix.setScale(width * scale / across, height * scale / down, across / 2, down / 2)
        video.setTransform(matrix)
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        // The detector counts a long press from any touch it sees, also one that `onDown` refuses.
        if (props?.playsOnPress == false) return super.onTouchEvent(event)
        val isTaken = gestures.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP || event.actionMasked == MotionEvent.ACTION_CANCEL) {
            stop()
        }
        return isTaken || super.onTouchEvent(event)
    }

    // Loading

    private fun load(props: LivePhotoViewProps) {
        stop()
        isReady = false
        loading?.cancel()
        photo.setImageBitmap(null)
        loading = Crosstive.scope.launch(Dispatchers.Main) {
            val still = try {
                withContext(Dispatchers.IO) { still(Crosstive.uri(props.photoUri, "drawable")) }
            } catch (_: FileNotFoundException) {
                return@launch events.failed(LivePhotoFailure(LivePhotoFailureReason.NOT_FOUND))
            } catch (_: IOException) {
                return@launch events.failed(LivePhotoFailure(LivePhotoFailureReason.UNREADABLE))
            }
            photo.setImageBitmap(still)
            val hasVideo = withContext(Dispatchers.IO) {
                try {
                    open(Crosstive.uri(props.videoUri, "raw")).close()
                    true
                } catch (_: IOException) {
                    false
                }
            }
            if (!hasVideo) {
                return@launch events.failed(LivePhotoFailure(LivePhotoFailureReason.NOT_FOUND))
            }
            isReady = true
            events.loaded()
        }
    }

    private fun open(uri: Uri): InputStream =
        context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException(uri.toString())

    /** The photo upright, and no larger than the screen needs. */
    private fun still(uri: Uri): Bitmap {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        open(uri).use { BitmapFactory.decodeStream(it, null, bounds) }
        val screen = resources.displayMetrics
        val longest = max(screen.widthPixels, screen.heightPixels)
        val options = BitmapFactory.Options().apply { inSampleSize = 1 }
        while (max(bounds.outWidth, bounds.outHeight) / (options.inSampleSize * 2) >= longest) {
            options.inSampleSize *= 2
        }
        val bitmap = open(uri).use { BitmapFactory.decodeStream(it, null, options) }
            ?: throw IOException("$uri is not a photo.")
        val exif = open(uri).use(::ExifInterface)
        if (exif.rotationDegrees == 0 && !exif.isFlipped) return bitmap
        val upright = Matrix().apply {
            if (exif.isFlipped) postScale(-1f, 1f)
            postRotate(exif.rotationDegrees.toFloat())
        }
        return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, upright, true)
    }

    // The surface

    override fun onSurfaceTextureAvailable(texture: SurfaceTexture, width: Int, height: Int) = Unit

    override fun onSurfaceTextureSizeChanged(texture: SurfaceTexture, width: Int, height: Int) {
        player?.let(::shape)
    }

    override fun onSurfaceTextureUpdated(texture: SurfaceTexture) = Unit

    override fun onSurfaceTextureDestroyed(texture: SurfaceTexture): Boolean {
        stop()
        return true
    }

    override fun close() {
        loading?.cancel()
        events = LivePhotoViewEvents()
        stop()
    }

    private companion object {
        /** Between the photo and the video, in milliseconds. */
        const val FADE = 150L
    }
}
