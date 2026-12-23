package io.github.hyodotdev.crosstive.visualeffects

import android.content.Context
import android.content.res.Configuration

/** Blurs what lies behind it. */
class BlurView(context: Context) :
    Backdrop(context),
    BlurViewSpec {
    override var events = BlurViewEvents()
    private var props: BlurViewProps? = null

    override fun update(props: BlurViewProps) {
        this.props = props
        val intensity = (props.intensity ?: 0.5f).coerceIn(0f, 1f)
        val shade = if (isDark(props.tint)) DARK else LIGHT
        // Without a blur only the color keeps text readable.
        val alpha = if (canBlur) intensity * 0.6f else intensity * 1.8f
        show(radius = intensity * 50, colors = listOf(shade.withAlpha(alpha.coerceAtMost(0.92f))))
    }

    override fun onConfigurationChanged(newConfig: Configuration?) {
        super.onConfigurationChanged(newConfig)
        props?.let(::update)
    }

    // The appearance may have changed while another screen was in front.
    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        props?.let(::update)
    }

    companion object {
        const val LIGHT = 0xFFF7F7F7.toInt()
        const val DARK = 0xFF1E1E1E.toInt()
    }
}
