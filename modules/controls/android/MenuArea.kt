package io.github.hyodotdev.crosstive.controls

import android.content.Context
import android.view.Menu
import android.view.View
import androidx.appcompat.widget.PopupMenu

/** An invisible area that opens a menu. */
class MenuArea(context: Context) :
    View(context),
    MenuAreaSpec {
    override var events = MenuAreaEvents()

    private var props = MenuAreaProps(emptyList(), null, null, null)

    override fun update(props: MenuAreaProps) {
        this.props = props
        contentDescription = props.label
        if (props.longPress == true) {
            setOnClickListener(null)
            isClickable = false
            setOnLongClickListener {
                open()
                true
            }
        } else {
            setOnLongClickListener(null)
            isLongClickable = false
            setOnClickListener { open() }
        }
    }

    private fun open() {
        val items = props.items
        val popup = PopupMenu(material(context), this)
        props.title?.let { popup.menu.add(Menu.NONE, TITLE, Menu.NONE, it).isEnabled = false }
        items.forEachIndexed { index, item ->
            popup.menu.add(Menu.NONE, index, Menu.NONE, item.title).apply {
                isEnabled = item.enabled ?: true
                isCheckable = item.checked != null
                isChecked = item.checked ?: false
            }
        }
        popup.setOnMenuItemClickListener { chosen ->
            events.chosen(ControlChoice(items[chosen.itemId].id))
            true
        }
        popup.show()
    }

    private companion object {
        const val TITLE = -1
    }
}
