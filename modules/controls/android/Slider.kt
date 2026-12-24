package io.github.hyodotdev.crosstive.controls

import android.content.Context
import android.content.res.ColorStateList
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.FrameLayout
import androidx.core.view.AccessibilityDelegateCompat
import androidx.core.view.ViewCompat
import androidx.core.view.accessibility.AccessibilityNodeInfoCompat
import androidx.core.view.accessibility.AccessibilityNodeProviderCompat
import com.google.android.material.slider.LabelFormatter
import com.google.android.material.slider.Slider as MaterialSlider
import io.github.hyodotdev.crosstive.MadeForAppearance
import kotlin.math.roundToLong

/** Material's slider. */
class Slider(context: Context) :
    FrameLayout(context),
    SliderSpec,
    MadeForAppearance {
    override var events = SliderEvents()

    private val slider = MaterialSlider(material(context)).apply { labelBehavior = LabelFormatter.LABEL_GONE }
    private val colors = slider.trackActiveTintList to slider.thumbTintList
    private var step = 0.0
    private var dragging = false

    /** The last value the app heard of, so a step is reported once. */
    private var last = 0.0

    private val held = HeldValue(this, 0.0, { dragging }) { value ->
        last = limited(value)
        slider.value = last.toFloat()
    }

    init {
        addView(slider, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        ViewCompat.getAccessibilityDelegate(slider)?.let {
            ViewCompat.setAccessibilityDelegate(slider, SmallSteps(it))
        }
        slider.addOnChangeListener { _, value, fromUser -> if (fromUser) moved(value.toDouble()) }
        slider.addOnSliderTouchListener(
            object : MaterialSlider.OnSliderTouchListener {
                override fun onStartTrackingTouch(slider: MaterialSlider) {
                    dragging = true
                }

                override fun onStopTrackingTouch(slider: MaterialSlider) {
                    dragging = false
                    // The range may have changed under the finger.
                    last = limited(last)
                    if (step > 0) slider.value = last.toFloat()
                    events.finished(SliderValue(last))
                }
            }
        )
    }

    override fun update(props: SliderProps) {
        val start = (props.minimum ?: 0.0).toFloat()
        val end = (props.maximum ?: 1.0).toFloat()
        // Material stops the app for an empty range.
        if (start >= end) {
            Log.w("Crosstive", "Slider: `minimum` $start is not below `maximum` $end")
            return
        }
        slider.valueFrom = start
        slider.valueTo = end
        slider.value = slider.value.coerceIn(start, end)
        step = props.step ?: 0.0
        val color = props.color?.let(::parseColor)?.let(ColorStateList::valueOf)
        slider.trackActiveTintList = color ?: colors.first
        slider.thumbTintList = color ?: colors.second
        slider.isEnabled = props.enabled ?: true
        slider.contentDescription = props.label
        held.take(props.value)
    }

    private fun moved(raw: Double) {
        val value = snapped(raw)
        if (value == last) return
        last = value
        held.report(value)
        events.changed(SliderValue(value))
        // A screen reader moves it without a touch.
        if (!dragging) events.finished(SliderValue(value))
    }

    /** [value], moved into the range: Material stops the app for one outside. */
    private fun limited(value: Double): Double {
        val shown = value.toFloat().coerceIn(slider.valueFrom, slider.valueTo)
        return if (shown == value.toFloat()) value else shown.toDouble()
    }

    /** [value], moved to the nearest step. */
    private fun snapped(value: Double): Double {
        if (step <= 0) return value
        val start = slider.valueFrom.toDouble()
        return (start + ((value - start) / step).roundToLong() * step).coerceAtMost(slider.valueTo.toDouble())
    }

    /**
     * Lets a screen reader move the slider by a tenth of its range, or by [step] when that is more.
     * Material moves one without a step of its own by `1`, which is all of `0` to `1`.
     */
    private inner class SmallSteps(private val material: AccessibilityDelegateCompat) :
        AccessibilityDelegateCompat() {
        override fun onInitializeAccessibilityNodeInfo(host: View, info: AccessibilityNodeInfoCompat) =
            material.onInitializeAccessibilityNodeInfo(host, info)

        override fun onInitializeAccessibilityEvent(host: View, event: AccessibilityEvent) =
            material.onInitializeAccessibilityEvent(host, event)

        override fun getAccessibilityNodeProvider(host: View): AccessibilityNodeProviderCompat? {
            val nodes = material.getAccessibilityNodeProvider(host) ?: return null
            return object : AccessibilityNodeProviderCompat() {
                override fun createAccessibilityNodeInfo(id: Int) = nodes.createAccessibilityNodeInfo(id)

                override fun findFocus(focus: Int) = nodes.findFocus(focus)

                override fun performAction(id: Int, action: Int, arguments: Bundle?): Boolean {
                    val direction = when (action) {
                        AccessibilityNodeInfo.ACTION_SCROLL_FORWARD -> 1
                        AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD -> -1
                        else -> return nodes.performAction(id, action, arguments)
                    }
                    val range = (slider.valueTo - slider.valueFrom).toDouble()
                    val target = Bundle()
                    target.putFloat(
                        AccessibilityNodeInfo.ACTION_ARGUMENT_PROGRESS_VALUE,
                        (last + direction * maxOf(step, range / 10)).toFloat()
                    )
                    return nodes.performAction(id, android.R.id.accessibilityActionSetProgress, target)
                }
            }
        }
    }
}
