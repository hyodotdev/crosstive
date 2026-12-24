package io.github.hyodotdev.crosstive.swatches

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.widget.LinearLayout
import android.widget.TextView

/** A colored box with a label, drawn with Android views. */
class Swatch(context: Context) :
    LinearLayout(context),
    SwatchSpec {
    override var events = SwatchEvents()

    private var props: SwatchProps? = null
    private val box = GradientDrawable()
    private val density = resources.displayMetrics.density
    private val label = TextView(context).apply {
        gravity = Gravity.CENTER
        setTextColor(Color.WHITE)
        setTypeface(typeface, Typeface.BOLD)
        textSize = 17f
    }
    private val note = TextView(context).apply {
        gravity = Gravity.CENTER
        setTextColor(Color.WHITE)
        textSize = 12f
    }

    init {
        orientation = VERTICAL
        gravity = Gravity.CENTER
        background = box
        addView(label)
        addView(note)
        setOnClickListener { events.pressed(SwatchPress(props?.label.orEmpty())) }
    }

    override fun update(props: SwatchProps) {
        this.props = props
        label.text = props.label
        note.text = props.note
        note.visibility = if (props.note == null) GONE else VISIBLE
        box.cornerRadius = props.cornerRadius.toFloat() * density
        box.setColor(if (props.tone == Tone.WARM) WARM else COOL)
    }

    override fun flash(times: UInt) {
        events.started()
        blink(times) {
            val props = props ?: return@blink
            events.flashed(
                SwatchReport(
                    props,
                    times,
                    (width / density).toDouble(),
                    (height / density).toDouble()
                )
            )
        }
    }

    /** Fades out and in [left] times, then calls [done]. */
    private fun blink(left: UInt, done: () -> Unit) {
        if (left == 0u) return done()
        animate().alpha(0.3f).setDuration(40).withEndAction {
            animate().alpha(1f).setDuration(40).withEndAction { blink(left - 1u, done) }
        }
    }

    private companion object {
        val WARM = Color.rgb(0xF5, 0x7C, 0x00)
        val COOL = Color.rgb(0x19, 0x76, 0xD2)
    }
}
