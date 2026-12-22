package io.github.hyodotdev.crosstive.visualeffects

import android.content.Context
import android.content.res.Configuration
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.Shader
import android.os.Build
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import androidx.annotation.RequiresApi

/**
 * Draws a blurred copy of what lies behind it, and colors over the copy.
 *
 * The copy does not hold pixels: it refers to what the views behind have drawn, so the graphics
 * processor blurs them as they are in this frame. It is a [ViewGroup], without children, because
 * only one may draw the views of others.
 */
abstract class Backdrop(context: Context) : ViewGroup(context) {
    private val blur = if (canBlur) Blur() else null
    private var colors = emptyList<Int>()

    init {
        setWillNotDraw(false)
        // A view behind may draw outside of its bounds, as React Native's do.
        clipChildren = false
    }

    /** Blurs over [radius] density-independent pixels and lays [colors] on top, the first one lowest. */
    protected fun show(radius: Float, colors: List<Int>) {
        this.colors = colors
        if (Build.VERSION.SDK_INT >=
            Build.VERSION_CODES.S
        ) {
            blur?.radius = radius * resources.displayMetrics.density
        }
        invalidate()
    }

    /** Whether [tint] is dark now. */
    protected fun isDark(tint: EffectTint?): Boolean = when (tint) {
        EffectTint.LIGHT -> false

        EffectTint.DARK -> true

        EffectTint.SYSTEM, null ->
            resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK ==
                Configuration.UI_MODE_NIGHT_YES
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) blur?.let(viewTreeObserver::addOnPreDrawListener)
    }

    override fun onDetachedFromWindow() {
        if (Build.VERSION.SDK_INT >=
            Build.VERSION_CODES.S
        ) {
            blur?.let(viewTreeObserver::removeOnPreDrawListener)
        }
        super.onDetachedFromWindow()
    }

    override fun onDraw(canvas: Canvas) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && canvas.isHardwareAccelerated) blur?.draw(canvas)
        for (color in colors) canvas.drawColor(color)
    }

    override fun onLayout(changed: Boolean, left: Int, top: Int, right: Int, bottom: Int) = Unit

    /** The blurred copy, recorded again before each frame that the window draws. */
    @RequiresApi(Build.VERSION_CODES.S)
    private inner class Blur : ViewTreeObserver.OnPreDrawListener {
        private val node = RenderNode("crosstive-backdrop")
        private val mine = IntArray(2)
        private val theirs = IntArray(2)

        var radius = 0f
            set(value) {
                field = value
                node.setRenderEffect(
                    if (value >
                        0
                    ) {
                        RenderEffect.createBlurEffect(value, value, Shader.TileMode.CLAMP)
                    } else {
                        null
                    }
                )
            }

        /** Recording alone asks for no further frame, so this does not keep the screen busy. */
        override fun onPreDraw(): Boolean {
            if (isShown && width > 0 && height > 0) record()
            return true
        }

        fun draw(canvas: Canvas) {
            if (node.hasDisplayList()) canvas.drawRenderNode(node)
        }

        private fun record() {
            val first = !node.hasDisplayList()
            node.setPosition(0, 0, width, height)
            val canvas = node.beginRecording(width, height)
            try {
                getLocationInWindow(mine)
                drawBehind(this@Backdrop, canvas)
            } finally {
                node.endRecording()
            }
            if (first) invalidate()
        }

        /** Draws, from the back, all that [view]'s window draws before [view]. */
        private fun drawBehind(view: View, canvas: Canvas) {
            val parent = view.parent as? ViewGroup ?: return
            drawBehind(parent, canvas)
            parent.getLocationInWindow(theirs)
            canvas.save()
            canvas.translate((theirs[0] - mine[0]).toFloat(), (theirs[1] - mine[1]).toFloat())
            parent.background?.draw(canvas)
            canvas.translate(-parent.scrollX.toFloat(), -parent.scrollY.toFloat())
            for (position in 0 until parent.childCount) {
                val child = parent.getChildAt(parent.getChildDrawingOrder(position))
                if (child === view) break
                if (child.visibility == VISIBLE) drawChild(canvas, child, drawingTime)
            }
            canvas.restore()
        }
    }

    companion object {
        /** Whether this Android can blur a part of a window. */
        val canBlur = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

        fun Int.withAlpha(alpha: Float): Int = Color.argb(
            (alpha.coerceIn(0f, 1f) * 255).toInt(),
            Color.red(this),
            Color.green(this),
            Color.blue(this)
        )
    }
}
