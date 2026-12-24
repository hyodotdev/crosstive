package io.github.hyodotdev.crosstive.controls

import android.content.Context
import android.text.TextUtils
import android.view.Gravity
import android.widget.FrameLayout
import androidx.appcompat.widget.PopupMenu
import com.google.android.material.R
import com.google.android.material.button.MaterialButton
import io.github.hyodotdev.crosstive.MadeForAppearance

/** A button that opens the list of options. */
class Picker(context: Context) :
    FrameLayout(context),
    PickerSpec,
    MadeForAppearance {
    override var events = PickerEvents()

    private val themed = material(context)
    private val button = MaterialButton(themed, null, R.attr.materialButtonTonalStyle).apply {
        maxLines = 1
        ellipsize = TextUtils.TruncateAt.END
        insetTop = 0
        insetBottom = 0
        setIconResource(R.drawable.mtrl_ic_arrow_drop_down)
        iconGravity = MaterialButton.ICON_GRAVITY_END
        setOnClickListener { open() }
    }
    private var props = PickerProps(emptyList(), null, null, null, null, null)
    private var shown: String? = null
    private val held = HeldValue<String?>(this, null) { show(it) }

    init {
        addView(button, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }

    override fun update(props: PickerProps) {
        this.props = props
        button.isEnabled = props.enabled ?: true
        held.take(props.selected)
    }

    private fun show(id: String?) {
        shown = id
        val title = props.options.firstOrNull { it.id == id }?.title ?: props.placeholder.orEmpty()
        button.text = title
        button.contentDescription = props.label?.let { "$it, $title" }
    }

    private fun open() {
        val options = props.options
        val popup = PopupMenu(themed, button, Gravity.START)
        options.forEachIndexed { index, option ->
            popup.menu.add(GROUP, index, index, option.title).isChecked = option.id == shown
        }
        popup.menu.setGroupCheckable(GROUP, true, true)
        popup.setOnMenuItemClickListener { item ->
            val id = options[item.itemId].id
            if (id != shown) {
                show(id)
                held.report(id)
                events.changed(ControlChoice(id))
            }
            true
        }
        popup.show()
    }

    private companion object {
        const val GROUP = 1
    }
}
