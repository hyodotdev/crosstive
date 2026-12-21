package io.github.hyodotdev.crosstive.images

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.Rect
import android.graphics.RenderEffect
import android.graphics.Shader
import android.graphics.drawable.Animatable
import android.graphics.drawable.AnimatedImageDrawable
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Drawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.DisplayMetrics
import android.util.Size
import android.util.TypedValue
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import com.bumptech.glide.Priority
import com.bumptech.glide.load.DataSource
import com.bumptech.glide.load.engine.DiskCacheStrategy
import com.bumptech.glide.load.engine.GlideException
import com.bumptech.glide.load.resource.bitmap.DownsampleStrategy
import com.bumptech.glide.load.resource.gif.GifDrawable
import com.bumptech.glide.request.RequestListener
import com.bumptech.glide.request.target.CustomTarget
import com.bumptech.glide.request.target.Target
import com.bumptech.glide.request.transition.Transition
import java.nio.ByteOrder
import java.util.concurrent.Executors
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** A picture loaded with Glide, shown over a placeholder or a BlurHash until it arrives. */
class Image(context: Context) :
    ViewGroup(context),
    ImageSpec {
    override var events = ImageEvents()

    private val placeholderView = ImageView(context)
    private val pictureView = ImageView(context)
    private var props = NOTHING

    /** The request that runs or ran last; another starts only when what it asks for changes. */
    private var request: Request? = null
    private var loading: Load? = null

    /** Counts requests, so an answer to an earlier one is dropped. */
    private var generation = 0

    /** The picture on screen, as it loaded. */
    private var picture: Picture? = null

    private var placeholderLoad: PlaceholderLoad? = null
    private var placeholderPicture: Drawable? = null
    private var placeholderFills = false

    /** The BlurHash's decoded size, which follows the view's shape. */
    private var placeholderSize: Size? = null

    /** The placeholder picture's own size in view pixels. */
    private var placeholderOwnSize: Size? = null

    /** What decides the bytes and the decoded size: a change of anything else does not reload. */
    private data class Request(
        val source: String,
        val headers: Map<String, String>?,
        val policy: CachePolicy,
        /** Pixels the picture must cover, or `null` for its own size. */
        val box: Size?
    ) {
        /** Whether a picture loaded for this request also serves `other`. */
        fun serves(other: Request): Boolean {
            if (source != other.source || headers != other.headers || policy != other.policy) {
                return false
            }
            val wanted = other.box ?: return box == null
            return box == null || (wanted.width <= box.width && wanted.height <= box.height)
        }
    }

    private class Picture(
        val load: Load,
        val drawable: Drawable,
        val source: String,
        val recyclingKey: String?,
        /** Own size in this view's pixels, which `none` and `scaleDown` show. */
        val size: Size
    ) {
        /** Blurs reading the bitmap; Glide gets it back only once they end. */
        var blurs = 0
        var released = false
    }

    init {
        // A covering picture is cropped to the view; the corners are the container's.
        clipChildren = true
        for (view in listOf(placeholderView, pictureView)) {
            view.scaleType = ImageView.ScaleType.FIT_XY
            view.importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
            addView(view)
        }
    }

    override fun update(props: ImageProps) {
        val previous = this.props
        this.props = props
        if (props.description == null) {
            contentDescription = null
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
        } else {
            contentDescription = props.description
            importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
        }
        if (previous.tintColor != props.tintColor) tint()
        if (previous.blurRadius != props.blurRadius) blur()
        if (previous.autoplay != props.autoplay) play(props.autoplay != false)
        if (previous.placeholder != props.placeholder || previous.blurhash != props.blurhash) {
            loadPlaceholder()
        }
        arrange()
        load()
    }

    override fun startAnimating() = play(true)

    override fun stopAnimating() = play(false)

    private fun play(playing: Boolean) {
        val animation = picture?.drawable as? Animatable ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && animation is AnimatedImageDrawable) {
            // Its start() after stop() begins at the first frame, so it keeps running and a
            // still of the frame it is on stands in for it while stopped.
            if (playing) {
                if (pictureView.drawable !== animation) pictureView.setImageDrawable(animation)
                animation.start()
            } else if (animation.isRunning && pictureView.drawable === animation) {
                pictureView.setImageDrawable(BitmapDrawable(resources, still(animation)))
            }
            return
        }
        if (playing) animation.start() else animation.stop()
    }

    /** The frame `drawable` shows now, at its own size. */
    private fun still(drawable: Drawable): Bitmap {
        val bitmap =
            Bitmap.createBitmap(
                max(1, drawable.intrinsicWidth),
                max(1, drawable.intrinsicHeight),
                Bitmap.Config.ARGB_8888
            )
        val bounds = Rect(drawable.bounds)
        drawable.setBounds(0, 0, bitmap.width, bitmap.height)
        drawable.draw(Canvas(bitmap))
        drawable.bounds = bounds
        return bitmap
    }

    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        setMeasuredDimension(
            getDefaultSize(0, widthMeasureSpec),
            getDefaultSize(0, heightMeasureSpec)
        )
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) {
        arrange()
        if (placeholderFills && placeholderSize != blurhashSize) loadPlaceholder()
        load()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (placeholderPicture == null) loadPlaceholder()
        load()
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        // Off screen the decoded pictures go back to Glide's memory cache, which a return reads.
        cancel()
        request = null
        clearPicture()
        placeholderLoad?.let { Pictures.requests.clear(it) }
        placeholderLoad = null
        setPlaceholder(null, fills = false)
    }

    // Loading

    /** Starts loading when what the request asks for changed, and the view knows its size. */
    private fun load() {
        val source = props.source
        if (source == null) {
            cancel()
            request = null
            clearPicture()
            placeholderView.visibility = GONE
            return
        }
        if (!isAttachedToWindow) return
        val fullSize = props.downscale == false || props.contentFit == ContentFit.NONE
        if (!fullSize && (width == 0 || height == 0)) return
        val next =
            Request(
                source,
                props.headers,
                props.cachePolicy ?: CachePolicy.DISK,
                if (fullSize) null else Size(width, height)
            )
        if (request?.serves(next) == true) return
        cancel()
        request = next
        val shown = picture
        if (shown != null && shown.source != source && shown.recyclingKey != props.recyclingKey) {
            clearPicture()
        }
        if (picture == null) placeholderView.visibility = VISIBLE
        events.loadStarted(ImageRequest(source))
        val model = Pictures.model(context, source, next.headers)
        if (model == null) return fail(source, "`$source` is not a URI")

        val load = Load(++generation, source, model, next.box)
        loading = load
        (model as? Remote)?.let { Pictures.listen(it.url, load.progress) }
        val request =
            Pictures.requests
                .load(model)
                .priority(
                    when (props.priority) {
                        ImagePriority.LOW -> Priority.LOW
                        ImagePriority.HIGH -> Priority.HIGH
                        else -> Priority.NORMAL
                    }
                ).diskCacheStrategy(
                    if (next.policy == CachePolicy.DISK) {
                        DiskCacheStrategy.AUTOMATIC
                    } else {
                        DiskCacheStrategy.NONE
                    }
                ).skipMemoryCache(next.policy == CachePolicy.NONE)
                .downsample(if (fullSize) DownsampleStrategy.NONE else Cover(source))
                .listener(load)
        if (fullSize || next.policy == CachePolicy.NONE || !Pictures.hasFullSize(model)) {
            request.into(load)
        } else {
            // A full-size picture in memory serves any box; Glide answers a memory hit inline.
            Pictures
                .fullSize(model)
                .onlyRetrieveFromCache(true)
                .listener(load.fromMemory)
                .error(request)
                .into(load)
        }
    }

    private fun cancel() {
        generation += 1
        val load = loading ?: return
        loading = null
        (load.model as? Remote)?.let { Pictures.stopListening(it.url, load.progress) }
        Pictures.requests.clear(load)
    }

    private fun fail(source: String, message: String) {
        clearPicture()
        placeholderView.visibility = VISIBLE
        events.failed(ImageFailure(source, message))
    }

    private fun show(load: Load, drawable: Drawable) {
        loading = null
        (load.model as? Remote)?.let { Pictures.stopListening(it.url, load.progress) }
        val decoded = pixels(drawable)
        val previous = picture
        picture =
            Picture(
                load,
                drawable,
                load.source,
                props.recyclingKey,
                onScreen(decoded, load.model, load.source)
            )
        pictureView.setImageDrawable(drawable)
        tint()
        blur()
        play(props.autoplay != false)
        arrange()
        // The picture shown before goes back to Glide once the new one is on screen.
        previous?.let(::release)

        if (load.box == null && request?.policy != CachePolicy.NONE) Pictures.keepFullSize(load.model)

        val fade = (props.transitionMs ?: 0u).toLong()
        pictureView.animate().cancel()
        if (fade > 0 && load.from != ImageOrigin.MEMORY && previous == null) {
            pictureView.alpha = 0f
            pictureView
                .animate()
                .alpha(1f)
                .setDuration(fade)
                .withEndAction { if (picture != null) placeholderView.visibility = GONE }
        } else {
            pictureView.alpha = 1f
            placeholderView.visibility = GONE
        }

        val animated = drawable is Animatable && (drawable as? GifDrawable)?.frameCount != 1
        val generation = load.generation
        val loaded = { size: Size ->
            if (generation == this.generation) {
                events.loaded(
                    ImageLoad(load.source, size.width.toUInt(), size.height.toUInt(), load.from, animated)
                )
            }
        }
        val known = Pictures.sizes.get(load.source) ?: (drawable as? GifDrawable)?.let(::gifSize)
        when {
            known != null -> loaded(known)

            load.box == null -> loaded(decoded.also { Pictures.sizes.put(load.source, it) })

            else ->
                worker.execute {
                    val own = Pictures.ownSize(context, load.model)
                    own?.let { Pictures.sizes.put(load.source, it) }
                    post { loaded(own ?: decoded) }
                }
        }
    }

    /** A GIF's own size, from its header, since Glide samples a GIF without asking `Cover`. */
    private fun gifSize(gif: GifDrawable): Size? {
        val bytes = gif.buffer.duplicate()
        if (bytes.limit() < 10) return null
        bytes.order(ByteOrder.LITTLE_ENDIAN)
        val size = Size(bytes.getShort(6).toInt() and 0xFFFF, bytes.getShort(8).toInt() and 0xFFFF)
        return size.takeIf { it.width > 0 && it.height > 0 }
    }

    /** The pixels Glide decoded. */
    private fun pixels(drawable: Drawable): Size =
        (drawable as? BitmapDrawable)?.bitmap?.let { Size(it.width, it.height) }
            ?: Size(max(1, drawable.intrinsicWidth), max(1, drawable.intrinsicHeight))

    /**
     * The view pixels a picture of `pixels` takes at its own size. A picture's pixel is a
     * density-independent pixel, as on iOS and the web; an app picture's density folder says
     * how many of its pixels make one.
     */
    private fun onScreen(pixels: Size, model: Any, source: String): Size {
        var unit = resources.displayMetrics.density
        // A file named `name@2x.png`, as React Native's assets are, has two pixels a point.
        SCALED.find(source)?.let { unit /= it.groupValues[1].toFloat() }
        if (model is Int) {
            val value = TypedValue()
            resources.getValue(model, value, true)
            if (value.density != TypedValue.DENSITY_DEFAULT && value.density != TypedValue.DENSITY_NONE) {
                unit *= DisplayMetrics.DENSITY_DEFAULT.toFloat() / value.density
            }
        }
        return Size((pixels.width * unit).roundToInt(), (pixels.height * unit).roundToInt())
    }

    private fun clearPicture() {
        val shown = picture ?: return
        picture = null
        pictureView.animate().cancel()
        pictureView.alpha = 1f
        pictureView.setImageDrawable(null)
        release(shown)
    }

    /** Gives `shown` back to Glide, once no blur reads its bitmap, which Glide may reuse. */
    private fun release(shown: Picture) {
        if (shown.blurs > 0) {
            shown.released = true
        } else {
            Pictures.requests.clear(shown.load)
        }
    }

    /** Draws every opaque pixel in `tintColor`, on the picture and on a placeholder picture. */
    private fun tint() {
        val filter = Pictures.color(props.tintColor)?.let {
            PorterDuffColorFilter(it, PorterDuff.Mode.SRC_IN)
        }
        pictureView.colorFilter = filter
        placeholderView.colorFilter = if (placeholderFills) null else filter
    }

    /** Blurs the picture by `blurRadius` points. */
    private fun blur() {
        val radius = ((props.blurRadius ?: 0.0) * resources.displayMetrics.density).toFloat()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val effect = radius.takeIf { it > 0 }?.let {
                RenderEffect.createBlurEffect(it, it, Shader.TileMode.CLAMP)
            }
            pictureView.setRenderEffect(effect)
            return
        }
        val shown = picture ?: return
        // Only a still picture blurs, so an animated one keeps what `play` put on screen.
        val bitmap = (shown.drawable as? BitmapDrawable)?.bitmap ?: return
        if (radius <= 0) {
            pictureView.setImageDrawable(shown.drawable)
            return
        }
        // The radius in the picture's own pixels, from the pixels it is drawn at.
        val drawn = frame(shown.size).width().coerceAtLeast(1)
        val scaled = radius * bitmap.width / drawn
        val wanted = props.blurRadius
        shown.blurs += 1
        worker.execute {
            val blurred = runCatching { Blur.blurred(bitmap, scaled) }.getOrNull()
            // The main thread's handler, since a view's own queue waits for it to be attached.
            main.post {
                shown.blurs -= 1
                if (shown.released && shown.blurs == 0) Pictures.requests.clear(shown.load)
                if (blurred != null && picture === shown && props.blurRadius == wanted) {
                    pictureView.setImageDrawable(BitmapDrawable(resources, blurred))
                }
            }
        }
    }

    /** A Glide request for the picture, and its answer. */
    private inner class Load(val generation: Int, val source: String, val model: Any, val box: Size?) :
        CustomTarget<Drawable>(box?.width ?: SIZE_ORIGINAL, box?.height ?: SIZE_ORIGINAL),
        RequestListener<Drawable> {
        var from = ImageOrigin.SOURCE

        val progress = { loaded: Long, total: Long ->
            if (generation == this@Image.generation) {
                events.progressed(ImageProgress(source, loaded.toDouble(), total.toDouble()))
            }
        }

        /** Listens to the look-up of the full-size picture in memory; a miss starts the request. */
        val fromMemory =
            object : RequestListener<Drawable> {
                override fun onResourceReady(
                    resource: Drawable,
                    model: Any,
                    target: Target<Drawable>,
                    dataSource: DataSource,
                    isFirstResource: Boolean
                ): Boolean {
                    from = ImageOrigin.MEMORY
                    return false
                }

                override fun onLoadFailed(
                    e: GlideException?,
                    model: Any?,
                    target: Target<Drawable>,
                    isFirstResource: Boolean
                ): Boolean {
                    Pictures.lostFullSize(this@Load.model)
                    return true
                }
            }

        override fun onResourceReady(
            resource: Drawable,
            model: Any,
            target: Target<Drawable>,
            dataSource: DataSource,
            isFirstResource: Boolean
        ): Boolean {
            from =
                when (dataSource) {
                    DataSource.MEMORY_CACHE -> ImageOrigin.MEMORY
                    DataSource.DATA_DISK_CACHE, DataSource.RESOURCE_DISK_CACHE -> ImageOrigin.DISK
                    else -> ImageOrigin.SOURCE
                }
            return false
        }

        override fun onLoadFailed(
            e: GlideException?,
            model: Any?,
            target: Target<Drawable>,
            isFirstResource: Boolean
        ): Boolean {
            if (generation == this@Image.generation) {
                loading = null
                (this.model as? Remote)?.let { Pictures.stopListening(it.url, progress) }
                val cause = e?.rootCauses?.firstOrNull()?.message ?: e?.message
                fail(source, cause ?: "The picture could not be loaded")
            }
            return true
        }

        override fun onResourceReady(resource: Drawable, transition: Transition<in Drawable>?) {
            if (generation == this@Image.generation) show(this, resource)
        }

        override fun onLoadCleared(placeholder: Drawable?) {
            if (picture?.load !== this) return
            picture = null
            pictureView.setImageDrawable(null)
        }
    }

    // Placeholder

    private val blurhashSize: Size
        get() {
            val height = if (width > 0) (32f * height / width).roundToInt() else 32
            return Size(32, height.coerceIn(1, 128))
        }

    /** Shows `placeholder`, or else `blurhash`, until the picture loads. */
    private fun loadPlaceholder() {
        placeholderLoad?.let { Pictures.requests.clear(it) }
        placeholderLoad = null
        val placeholder = props.placeholder
        val hash = props.blurhash
        if (!isAttachedToWindow) return
        if (placeholder != null) {
            setPlaceholder(null, fills = false)
            val model = Pictures.model(context, placeholder, null) ?: return
            val load = PlaceholderLoad(placeholder, model)
            placeholderLoad = load
            Pictures.requests
                .load(model)
                .downsample(DownsampleStrategy.NONE)
                .into(load)
        } else if (hash != null) {
            val size = blurhashSize
            placeholderSize = size
            worker.execute {
                val bitmap = BlurHash.bitmap(hash, size.width, size.height)
                post {
                    if (props.placeholder == null && props.blurhash == hash) {
                        setPlaceholder(bitmap?.let { BitmapDrawable(resources, it) }, fills = true)
                    }
                }
            }
        } else {
            setPlaceholder(null, fills = false)
        }
    }

    private inner class PlaceholderLoad(val placeholder: String, val model: Any) :
        CustomTarget<Drawable>(SIZE_ORIGINAL, SIZE_ORIGINAL) {
        override fun onResourceReady(resource: Drawable, transition: Transition<in Drawable>?) {
            if (placeholderLoad === this && props.placeholder == placeholder) {
                setPlaceholder(resource, fills = false, onScreen(pixels(resource), model, placeholder))
            }
        }

        override fun onLoadCleared(placeholder: Drawable?) {
            if (placeholderLoad === this) setPlaceholder(null, fills = false)
        }
    }

    private fun setPlaceholder(drawable: Drawable?, fills: Boolean, size: Size? = null) {
        placeholderPicture = drawable
        placeholderFills = fills
        placeholderOwnSize = size
        if (!fills) placeholderSize = null
        placeholderView.setImageDrawable(drawable)
        tint()
        arrange()
    }

    // Layout

    /** Puts the placeholder and the picture where `contentFit` and `contentPosition` say. */
    private fun arrange() {
        val own = placeholderOwnSize
        place(placeholderView, if (placeholderFills || own == null) Rect(0, 0, width, height) else frame(own))
        place(pictureView, frame(picture?.size ?: Size(0, 0)))
    }

    private fun place(view: View, frame: Rect) {
        view.measure(
            MeasureSpec.makeMeasureSpec(frame.width(), MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(frame.height(), MeasureSpec.EXACTLY)
        )
        view.layout(frame.left, frame.top, frame.right, frame.bottom)
    }

    /** Where a picture of `size` pixels sits, as `contentFit` and `contentPosition` say. */
    private fun frame(size: Size): Rect {
        if (size.width <= 0 || size.height <= 0) return Rect(0, 0, width, height)
        val across = width.toFloat() / size.width
        val down = height.toFloat() / size.height
        val factor =
            when (props.contentFit ?: ContentFit.COVER) {
                ContentFit.COVER -> max(across, down)
                ContentFit.CONTAIN -> min(across, down)
                ContentFit.FILL -> 0f
                ContentFit.NONE -> 1f
                ContentFit.SCALE_DOWN -> min(1f, min(across, down))
            }
        val drawnWidth = if (factor == 0f) width else ceil(size.width * factor).toInt()
        val drawnHeight = if (factor == 0f) height else ceil(size.height * factor).toInt()
        val (horizontal, vertical) =
            when (props.contentPosition ?: ContentPosition.CENTER) {
                ContentPosition.CENTER -> 0.5f to 0.5f
                ContentPosition.TOP -> 0.5f to 0f
                ContentPosition.BOTTOM -> 0.5f to 1f
                ContentPosition.LEFT -> 0f to 0.5f
                ContentPosition.RIGHT -> 1f to 0.5f
                ContentPosition.TOP_LEFT -> 0f to 0f
                ContentPosition.TOP_RIGHT -> 1f to 0f
                ContentPosition.BOTTOM_LEFT -> 0f to 1f
                ContentPosition.BOTTOM_RIGHT -> 1f to 1f
            }
        val left = ((width - drawnWidth) * horizontal).roundToInt()
        val top = ((height - drawnHeight) * vertical).roundToInt()
        return Rect(left, top, left + drawnWidth, top + drawnHeight)
    }

    /**
     * Decodes no larger than needed to cover the view, and never larger than the picture. It
     * records the picture's own upright size as Glide reads it, which no other place knows when
     * the bytes are not kept on disk. Equal for one source, so memory cache keys still match.
     */
    private data class Cover(val source: String) : DownsampleStrategy() {
        override fun getScaleFactor(
            sourceWidth: Int,
            sourceHeight: Int,
            requestedWidth: Int,
            requestedHeight: Int
        ): Float {
            if (sourceWidth <= 0 || sourceHeight <= 0) return 1f
            Pictures.sizes.put(source, Size(sourceWidth, sourceHeight))
            val across = requestedWidth.toFloat() / sourceWidth
            return min(1f, max(across, requestedHeight.toFloat() / sourceHeight))
        }

        override fun getSampleSizeRounding(
            sourceWidth: Int,
            sourceHeight: Int,
            requestedWidth: Int,
            requestedHeight: Int
        ) = SampleSizeRounding.QUALITY
    }

    private companion object {
        val SCALED = Regex("""@(\d+(?:\.\d+)?)x\.\w+(?:[?#].*)?$""")

        /** Decodes placeholders, picture sizes, and blurs off the main thread. */
        val worker = Executors.newFixedThreadPool(2)

        val main = Handler(Looper.getMainLooper())

        val NOTHING =
            ImageProps(
                source = null,
                headers = null,
                placeholder = null,
                blurhash = null,
                contentFit = null,
                contentPosition = null,
                transitionMs = null,
                recyclingKey = null,
                priority = null,
                cachePolicy = null,
                tintColor = null,
                blurRadius = null,
                autoplay = null,
                downscale = null,
                description = null
            )
    }
}
