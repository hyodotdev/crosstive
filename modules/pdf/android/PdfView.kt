package io.github.hyodotdev.crosstive.pdf

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RectF
import android.os.Bundle
import android.util.LruCache
import android.util.Size
import android.view.GestureDetector
import android.view.MotionEvent
import android.view.ScaleGestureDetector
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import android.widget.OverScroller
import io.github.hyodotdev.crosstive.Crosstive
import java.util.concurrent.CancellationException
import java.util.concurrent.Executors
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The pages of a PDF file. Everything but reading the file runs on the main thread. */
@SuppressLint("ViewConstructor")
class PdfView(context: Context) :
    View(context),
    PdfViewSpec,
    AutoCloseable {
    override var events = PdfViewEvents()

    private val density = resources.displayMetrics.density
    private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val paper = Paint().apply { color = Color.WHITE }
    private val worker = Executors.newSingleThreadExecutor().asCoroutineDispatcher()

    private var props: PdfViewProps? = null
    private var file: PdfFile? = null
    private var sizes: List<Size> = emptyList()
    private var loading: Job? = null
    private var sharpening: Job? = null
    private var describing: Job? = null

    /** The place of each page while it fits the width. Zooming multiplies it. */
    private var places: List<RectF> = emptyList()
    private var zoom = 1f
    private var offsetX = 0f
    private var offsetY = 0f

    /** Pages at the size that fits the width, at least as many as are on screen. */
    private var pictures = LruCache<Int, Bitmap>(PICTURES)
    private val drawing = mutableSetOf<Int>()

    /** The part on screen in full detail, and where it belongs while the page fits the width. */
    private var detail: Pair<Bitmap, RectF>? = null
    private var lastPage: Int? = null

    /** The page to show once the view has a size. */
    private var waiting: Int? = null

    private val scroller = OverScroller(context)
    private val maxZoom get() = (props?.maxZoom ?: 4.0).toFloat().coerceAtLeast(1f)

    private val pinch = ScaleGestureDetector(
        context,
        object : ScaleGestureDetector.SimpleOnScaleGestureListener() {
            override fun onScale(detector: ScaleGestureDetector): Boolean {
                zoomTo(zoom * detector.scaleFactor, detector.focusX, detector.focusY)
                return true
            }
        }
    )

    private val touch = GestureDetector(
        context,
        object : GestureDetector.SimpleOnGestureListener() {
            override fun onDown(event: MotionEvent): Boolean {
                scroller.forceFinished(true)
                return true
            }

            override fun onScroll(first: MotionEvent?, event: MotionEvent, dx: Float, dy: Float): Boolean {
                parent?.requestDisallowInterceptTouchEvent(true)
                moveTo(offsetX + dx, offsetY + dy)
                return true
            }

            override fun onFling(first: MotionEvent?, event: MotionEvent, vx: Float, vy: Float): Boolean {
                scroller.fling(
                    offsetX.roundToInt(),
                    offsetY.roundToInt(),
                    -vx.roundToInt(),
                    -vy.roundToInt(),
                    0,
                    farthestX().roundToInt(),
                    0,
                    farthestY().roundToInt()
                )
                postInvalidateOnAnimation()
                return true
            }

            override fun onDoubleTap(event: MotionEvent): Boolean {
                zoomTo(if (zoom > 1.01f) 1f else minOf(2f, maxZoom), event.x, event.y)
                sharpen()
                return true
            }

            override fun onSingleTapConfirmed(event: MotionEvent): Boolean {
                follow(event.x, event.y)
                return true
            }
        }
    )

    override fun update(props: PdfViewProps) {
        val old = this.props
        this.props = props
        if (old == null || old.uri != props.uri || old.password != props.password) {
            load(props)
        } else if (old.pageGap != props.pageGap || old.maxZoom != props.maxZoom) {
            arrange()
            zoomTo(zoom, 0f, 0f)
        }
    }

    override fun goToPage(page: UInt) = show(page.toInt())

    override fun close() {
        loading?.cancel()
        drop()
        worker.close()
    }

    private fun load(props: PdfViewProps) {
        loading?.cancel()
        drop()
        waiting = (props.initialPage ?: 0u).toInt()
        invalidate()
        loading = Crosstive.scope.launch(Dispatchers.Main) {
            var opened: PdfFile? = null
            try {
                val sizes = withContext(Dispatchers.IO) {
                    val file = PdfFile.open(props.uri, props.password).also { opened = it }
                    List(file.pageCount, file::size)
                }
                begin(opened!!, sizes)
            } catch (error: PdfError) {
                opened?.close()
                // The app shows another file by now.
                ensureActive()
                events.failed(PdfFailure(error.reason))
            } catch (error: CancellationException) {
                opened?.close()
                throw error
            }
        }
    }

    private fun begin(file: PdfFile, sizes: List<Size>) {
        this.file = file
        this.sizes = sizes
        zoom = 1f
        events.loaded(info(sizes.size, sizes[0]))
        arrange()
    }

    private fun drop() {
        sharpening?.cancel()
        describing?.cancel()
        contentDescription = null
        // It waits for the page being drawn, so it does not wait here.
        file?.let { Crosstive.scope.launch(Dispatchers.IO) { it.close() } }
        file = null
        sizes = emptyList()
        places = emptyList()
        pictures = LruCache(PICTURES)
        drawing.clear()
        detail = null
        lastPage = null
    }

    override fun onSizeChanged(width: Int, height: Int, oldWidth: Int, oldHeight: Int) {
        if (width != oldWidth && file != null) {
            // The same page stays on top at the new width.
            if (waiting == null) waiting = lastPage
            pictures = LruCache(PICTURES)
            detail = null
        }
        arrange()
    }

    private fun arrange() {
        if (width == 0 || sizes.isEmpty()) return
        val gap = (props?.pageGap ?: 8.0).coerceAtLeast(0.0).toFloat() * density
        var top = 0f
        places = sizes.map { size ->
            val height = if (size.width == 0) 0f else width.toFloat() * size.height / size.width
            RectF(0f, top, width.toFloat(), top + height).also { top += height + gap }
        }
        waiting?.let {
            waiting = null
            show(it)
        } ?: moveTo(offsetX, offsetY)
    }

    private fun show(page: Int) {
        if (places.isEmpty()) {
            waiting = page
            return
        }
        scroller.forceFinished(true)
        moveTo(offsetX, places[page.coerceIn(places.indices)].top * zoom)
        sharpen()
    }

    private fun farthestX() = (width * zoom - width).coerceAtLeast(0f)

    private fun farthestY() = ((places.lastOrNull()?.bottom ?: 0f) * zoom - height).coerceAtLeast(0f)

    private fun moveTo(x: Float, y: Float) {
        offsetX = x.coerceIn(0f, farthestX())
        offsetY = y.coerceIn(0f, farthestY())
        tellPage()
        invalidate()
    }

    /** Zooms around a point of the view, which stays where it is. */
    private fun zoomTo(value: Float, x: Float, y: Float) {
        val next = value.coerceIn(1f, maxZoom)
        val change = next / zoom
        zoom = next
        moveTo((offsetX + x) * change - x, (offsetY + y) * change - y)
    }

    private fun tellPage() {
        val middle = (offsetY + height / 2f) / zoom
        val page = places.indexOfLast { it.top <= middle }.coerceAtLeast(0)
        if (places.isEmpty() || page == lastPage) return
        lastPage = page
        describe(page)
        events.pageChanged(PdfPosition(page.toUInt(), places.size.toUInt()))
    }

    /** Gives a screen reader the text of the page, where Android can read it. */
    private fun describe(page: Int) {
        val file = file ?: return
        describing?.cancel()
        describing = Crosstive.scope.launch(Dispatchers.Main) {
            val text = withContext(worker) { file.text(page) }
            contentDescription = text
        }
    }

    override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
        super.onInitializeAccessibilityNodeInfo(info)
        if (canScrollVertically(1)) info.addAction(AccessibilityAction.ACTION_SCROLL_FORWARD)
        if (canScrollVertically(-1)) info.addAction(AccessibilityAction.ACTION_SCROLL_BACKWARD)
        info.isScrollable = canScrollVertically(1) || canScrollVertically(-1)
    }

    /** A screen reader scrolls page by page, because it reads the page in the middle. */
    override fun performAccessibilityAction(action: Int, arguments: Bundle?): Boolean {
        val step = when (action) {
            AccessibilityNodeInfo.ACTION_SCROLL_FORWARD -> 1
            AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD -> -1
            else -> return super.performAccessibilityAction(action, arguments)
        }
        if (!canScrollVertically(step)) return false
        val place = places[((lastPage ?: 0) + step).coerceIn(places.indices)]
        scroller.forceFinished(true)
        moveTo(offsetX, place.centerY() * zoom - height / 2f)
        sharpen()
        return true
    }

    override fun computeScroll() {
        if (!scroller.computeScrollOffset()) return
        moveTo(scroller.currX.toFloat(), scroller.currY.toFloat())
        if (scroller.isFinished) sharpen() else postInvalidateOnAnimation()
    }

    @SuppressLint("ClickableViewAccessibility")
    override fun onTouchEvent(event: MotionEvent): Boolean {
        if (event.actionMasked == MotionEvent.ACTION_POINTER_DOWN) {
            parent?.requestDisallowInterceptTouchEvent(true)
        }
        pinch.onTouchEvent(event)
        if (!pinch.isInProgress) touch.onTouchEvent(event)
        if (event.actionMasked == MotionEvent.ACTION_UP) sharpen()
        return true
    }

    override fun canScrollVertically(direction: Int) = canScroll(direction, offsetY, farthestY())

    override fun canScrollHorizontally(direction: Int) = canScroll(direction, offsetX, farthestX())

    private fun canScroll(direction: Int, offset: Float, farthest: Float) =
        if (direction < 0) offset > 0 else offset < farthest

    override fun onDraw(canvas: Canvas) {
        canvas.translate(-offsetX, -offsetY)
        canvas.scale(zoom, zoom)
        val seen = seen()
        // With less room than pages on screen, each picture would push out another one without end.
        val room = maxOf(PICTURES, places.count { RectF.intersects(it, seen) } + 2)
        if (pictures.maxSize() != room) pictures.resize(room)
        places.forEachIndexed { page, place ->
            if (!RectF.intersects(place, seen)) return@forEachIndexed
            canvas.drawRect(place, paper)
            pictures.get(page)?.let { canvas.drawBitmap(it, null, place, paint) } ?: draw(page)
        }
        detail?.let { (bitmap, place) -> canvas.drawBitmap(bitmap, null, place, paint) }
    }

    /** What the view shows, in the places of the pages. */
    private fun seen() = RectF(offsetX, offsetY, offsetX + width, offsetY + height)
        .apply { set(left / zoom, top / zoom, right / zoom, bottom / zoom) }

    private fun draw(page: Int) {
        val file = file ?: return
        val place = places[page]
        if (place.height() < 1 || !drawing.add(page)) return
        val (cache, sizes) = pictures to sizes
        Crosstive.scope.launch(Dispatchers.Main) {
            val picture = withContext(worker) {
                // A very long page is drawn smaller, so it fits into memory.
                val scale = minOf(1f, MAX_HEIGHT / place.height())
                val bitmap = Bitmap.createBitmap(
                    (place.width() * scale).roundToInt().coerceAtLeast(1),
                    (place.height() * scale).roundToInt().coerceAtLeast(1),
                    Bitmap.Config.ARGB_8888
                )
                val matrix = fitting(sizes[page], bitmap.width.toFloat(), bitmap.height.toFloat())
                bitmap.takeIf { file.render(page, it, matrix) }
            }
            if (file !== this@PdfView.file) return@launch
            drawing.remove(page)
            if (picture != null) cache.put(page, picture)
            invalidate()
        }
    }

    /** Draws what is on screen again in full detail, once the user holds still. */
    private fun sharpen() {
        sharpening?.cancel()
        val file = file ?: return
        if (zoom <= 1.01f || width == 0 || height == 0) {
            detail = null
            invalidate()
            return
        }
        sharpening = Crosstive.scope.launch(Dispatchers.Main) {
            delay(150)
            if (!scroller.isFinished) return@launch
            val (seen, zoom) = seen() to zoom
            val sizes = sizes
            val screen = Size(width, height)
            val pages = places.withIndex().filter { RectF.intersects(it.value, seen) }
            val picture = withContext(worker) {
                val bitmap = Bitmap.createBitmap(screen.width, screen.height, Bitmap.Config.ARGB_8888)
                for ((page, place) in pages) {
                    val matrix = fitting(sizes[page], place.width() * zoom, place.height() * zoom)
                    matrix.postTranslate((place.left - seen.left) * zoom, (place.top - seen.top) * zoom)
                    file.render(page, bitmap, matrix)
                }
                bitmap
            }
            if (file !== this@PdfView.file) return@launch
            detail = picture to seen
            invalidate()
        }
    }

    private fun fitting(size: Size, width: Float, height: Float) =
        Matrix().apply { setScale(width / size.width, height / size.height) }

    private fun follow(x: Float, y: Float) {
        val file = file ?: return
        val (atX, atY) = (offsetX + x) / zoom to (offsetY + y) / zoom
        val page = places.indexOfFirst { it.contains(atX, atY) }
        if (page < 0) return
        val scale = sizes[page].width / places[page].width()
        val (pointX, pointY) = atX * scale to (atY - places[page].top) * scale
        Crosstive.scope.launch(Dispatchers.Main) {
            val links = withContext(worker) { file.links(page) }
            if (file !== this@PdfView.file) return@launch
            val link = links.firstOrNull { link -> link.areas.any { it.contains(pointX, pointY) } }
            link?.page?.let(::show)
            link?.url?.let { events.linkPressed(PdfLink(it)) }
        }
    }

    private companion object {
        const val PICTURES = 6
        const val MAX_HEIGHT = 8192f
    }
}

private val PdfError.reason
    get() = when (this) {
        is PdfError.NotFound -> PdfFailureReason.NOT_FOUND
        is PdfError.Network -> PdfFailureReason.NETWORK
        is PdfError.WrongPassword -> PdfFailureReason.WRONG_PASSWORD
        is PdfError.Unavailable -> PdfFailureReason.UNAVAILABLE
        else -> PdfFailureReason.UNREADABLE
    }
