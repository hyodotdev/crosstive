package io.github.hyodotdev.crosstive.controls

import android.content.Context
import android.content.res.ColorStateList
import android.text.TextUtils
import android.view.View
import android.widget.FrameLayout
import android.widget.LinearLayout
import androidx.core.graphics.ColorUtils
import com.google.android.material.R
import com.google.android.material.button.MaterialButton
import com.google.android.material.button.MaterialButtonToggleGroup
import io.github.hyodotdev.crosstive.MadeForAppearance

/** Material's connected buttons, of which one is on. */
class SegmentedControl(context: Context) :
    FrameLayout(context),
    SegmentedControlSpec,
    MadeForAppearance {
    override var events = SegmentedControlEvents()

    private val themed = material(context)
    private val group = MaterialButtonToggleGroup(themed).apply { isSingleSelection = true }
    private var options: List<ControlOption> = emptyList()
    private var color: String? = null

    /** Set while this view changes the group, whose listener then reports nothing. */
    private var moving = false
    private val held = HeldValue<String?>(this, null) { show(it) }

    init {
        addView(group, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        group.addOnButtonCheckedListener { _, button, checked ->
            val option = group.findViewById<View>(button)?.tag as? ControlOption
            if (moving || option == null) return@addOnButtonCheckedListener
            if (checked) {
                held.report(option.id)
                events.changed(ControlChoice(option.id))
            } else if (group.checkedButtonId == View.NO_ID) {
                // A tap on the option that is on leaves it on.
                show(option.id)
            }
        }
    }

    override fun update(props: SegmentedControlProps) {
        if (props.options != options || props.color != color) {
            options = props.options
            color = props.color
            moving = true
            group.removeAllViews()
            options.forEach { group.addView(button(it)) }
            moving = false
        }
        group.isEnabled = props.enabled ?: true
        held.take(props.selected)
    }

    private fun button(option: ControlOption) =
        MaterialButton(themed, null, R.attr.materialButtonOutlinedStyle).apply {
            id = generateViewId()
            tag = option
            text = option.title
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            insetTop = 0
            insetBottom = 0
            setPadding(0, 0, 0, 0)
            color?.let(::parseColor)?.let { paint(this, it) }
            layoutParams = LinearLayout.LayoutParams(0, LayoutParams.MATCH_PARENT, 1f)
        }

    private fun paint(button: MaterialButton, color: Int) {
        val on = intArrayOf(android.R.attr.state_checked)
        val text = if (ColorUtils.calculateLuminance(color) > LIGHT) BLACK else WHITE
        button.backgroundTintList = ColorStateList(arrayOf(on, intArrayOf()), intArrayOf(color, 0))
        button.setTextColor(
            ColorStateList(arrayOf(on, intArrayOf()), intArrayOf(text, button.currentTextColor))
        )
    }

    private fun show(id: String?) {
        moving = true
        val index = options.indexOfFirst { it.id == id }
        if (index < 0) group.clearChecked() else group.check(group.getChildAt(index).id)
        moving = false
    }

    private companion object {
        const val BLACK = 0xFF000000.toInt()
        const val WHITE = 0xFFFFFFFF.toInt()

        /** The luminance above which black text is easier to read than white. */
        const val LIGHT = 0.36
    }
}
