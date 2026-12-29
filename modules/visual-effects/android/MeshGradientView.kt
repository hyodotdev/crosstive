package io.github.hyodotdev.crosstive.visualeffects

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.os.Build
import android.view.View

/** Draws a gradient between the colors of a grid. */
class MeshGradientView(context: Context) :
    View(context),
    MeshGradientViewSpec {
    override var events = MeshGradientViewEvents()
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.DITHER_FLAG)

    /** What the app asked for last, and what shows on the way there. */
    private var target: Mesh? = null
    private var mesh: Mesh? = null
    private var animator: ValueAnimator? = null

    init {
        // The graphics processor draws vertices since Android 10.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) setLayerType(LAYER_TYPE_SOFTWARE, null)
    }

    override fun update(props: MeshGradientViewProps) {
        val to = Mesh.of(props)
        // The app rendered again, which must not start the way there anew.
        if (to == target) return
        target = to
        animator?.cancel()
        animator = null
        val from = mesh
        val duration = props.transitionMs?.toLong() ?: 0
        if (duration <= 0 || from == null || to == null || !from.hasShapeOf(to)) {
            show(to)
            return
        }
        animator = ValueAnimator.ofFloat(0f, 1f).apply {
            this.duration = duration
            addUpdateListener { show(from.mixedWith(to, it.animatedFraction)) }
            start()
        }
    }

    private fun show(mesh: Mesh?) {
        this.mesh = mesh
        invalidate()
    }

    override fun onDetachedFromWindow() {
        // It ends at the new colors. Ending it once more would bring them back over later ones.
        animator?.end()
        animator = null
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        mesh?.draw(canvas, width.toFloat(), height.toFloat(), paint)
    }
}

/** The points of a grid. Each has [CHANNELS] numbers: x, y, and the color's red, green, blue, and alpha. */
private class Mesh(private val columns: Int, private val values: FloatArray) {
    private val rows = values.size / CHANNELS / columns

    /** Triangles along a side of a cell: fewer in a big grid, since `drawVertices` counts corners in 16 bits. */
    private val steps = (MOST_STEPS downTo 1).firstOrNull {
        ((columns - 1) * it + 1) * ((rows - 1) * it + 1) <= MOST_CORNERS
    } ?: 1

    override fun equals(other: Any?) =
        other is Mesh && columns == other.columns && values.contentEquals(other.values)

    override fun hashCode() = 31 * columns + values.contentHashCode()

    fun hasShapeOf(other: Mesh) = columns == other.columns && values.size == other.values.size

    fun mixedWith(other: Mesh, part: Float) =
        Mesh(columns, FloatArray(values.size) { values[it] + (other.values[it] - values[it]) * part })

    fun draw(canvas: Canvas, width: Float, height: Float, paint: Paint) {
        val across = (columns - 1) * steps + 1
        val down = (rows - 1) * steps + 1
        val vertices = FloatArray(across * down * 2)
        val colors = IntArray(across * down)
        val point = FloatArray(CHANNELS)
        for (index in colors.indices) {
            sample(index % across, index / across, point)
            vertices[index * 2] = point[0] * width
            vertices[index * 2 + 1] = point[1] * height
            colors[index] = Color.argb(byte(point[5]), byte(point[2]), byte(point[3]), byte(point[4]))
        }
        val triangles = ShortArray((across - 1) * (down - 1) * 6)
        var next = 0
        for (row in 0 until down - 1) {
            for (column in 0 until across - 1) {
                val corner = row * across + column
                for (offset in intArrayOf(0, 1, across, 1, across + 1, across)) {
                    triangles[next++] = (corner + offset).toShort()
                }
            }
        }
        canvas.drawVertices(
            Canvas.VertexMode.TRIANGLES, vertices.size, vertices, 0, null, 0, colors, 0,
            triangles, 0, triangles.size, paint
        )
    }

    private fun byte(value: Float) = (value.coerceIn(0f, 1f) * 255 + 0.5f).toInt()

    /** Puts the point [x] and [y] steps into the grid into [out], on a Catmull-Rom surface through its points. */
    private fun sample(x: Int, y: Int, out: FloatArray) {
        val column = (x / steps).coerceAtMost(columns - 2)
        val row = (y / steps).coerceAtMost(rows - 2)
        val across = weights((x - column * steps).toFloat() / steps)
        val down = weights((y - row * steps).toFloat() / steps)
        for (channel in 0 until CHANNELS) {
            var sum = 0f
            for (i in 0..3) {
                for (j in 0..3) {
                    sum += down[i] * across[j] * at(column + j - 1, row + i - 1, channel)
                }
            }
            out[channel] = sum
        }
    }

    /** A value of the grid, which goes on straight past its edges. */
    private fun at(column: Int, row: Int, channel: Int): Float = when {
        column < 0 -> 2 * at(0, row, channel) - at(1, row, channel)
        column >= columns -> 2 * at(columns - 1, row, channel) - at(columns - 2, row, channel)
        row < 0 -> 2 * at(column, 0, channel) - at(column, 1, channel)
        row >= rows -> 2 * at(column, rows - 1, channel) - at(column, rows - 2, channel)
        else -> values[(row * columns + column) * CHANNELS + channel]
    }

    private fun weights(t: Float) = floatArrayOf(
        ((2 - t) * t - 1) * t / 2,
        ((3 * t - 5) * t * t + 2) / 2,
        ((4 - 3 * t) * t + 1) * t / 2,
        (t - 1) * t * t / 2
    )

    companion object {
        private const val CHANNELS = 6

        private const val MOST_STEPS = 12
        private const val MOST_CORNERS = 65536

        /** Nothing when the colors or points do not fill the grid. */
        fun of(props: MeshGradientViewProps): Mesh? {
            val columns = props.columns.toInt()
            val colors = props.colors.map { parseColor(it) ?: return null }
            if (columns < 2 || colors.size < columns * 2 || colors.size % columns != 0) return null
            val points = props.points
            if (points != null && points.size != colors.size) return null
            val rows = colors.size / columns
            val values = colors.flatMapIndexed { index, color ->
                listOf(
                    points?.get(index)?.x ?: (index % columns / (columns - 1f)),
                    points?.get(index)?.y ?: (index / columns / (rows - 1f)),
                    Color.red(color) / 255f,
                    Color.green(color) / 255f,
                    Color.blue(color) / 255f,
                    Color.alpha(color) / 255f
                )
            }
            return Mesh(columns, values.toFloatArray())
        }
    }
}
