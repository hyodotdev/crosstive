package io.github.hyodotdev.crosstive.visualeffects

import android.content.Context
import android.content.res.Configuration
import android.graphics.Color

/** Android has no Liquid Glass, so this is a light blur with the glass's color. */
class GlassView(context: Context) :
    Backdrop(context),
    GlassViewSpec {
    override var events = GlassViewEvents()
    private var props: GlassViewProps? = null

    override fun update(props: GlassViewProps) {
        this.props = props
        val shade = if (isDark(props.tint)) BlurView.DARK else BlurView.LIGHT
        val clear = props.variant == GlassVariant.CLEAR
        val alpha = if (canBlur) (if (clear) 0.15f else 0.45f) else (if (clear) 0.6f else 0.9f)
        val color = props.color?.let(::parseColor)
        show(
            radius = if (clear) 8f else 20f,
            colors = listOfNotNull(
                shade.withAlpha(alpha),
                color?.let { it.withAlpha(Color.alpha(it) / 255f * 0.7f) }
            )
        )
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
}

/** `#RRGGBB` or `#RRGGBBAA`. */
internal fun parseColor(color: String): Int? {
    val digits = color.removePrefix("#").takeIf { it.length == color.length - 1 } ?: return null
    val value = digits.toLongOrNull(16) ?: return null
    return when (digits.length) {
        6 -> (value or 0xFF000000).toInt()
        8 -> ((value shr 8) or ((value and 0xFF) shl 24)).toInt()
        else -> null
    }
}
