package io.github.hyodotdev.crosstive.controls

import android.content.Context
import android.content.res.ColorStateList
import android.util.Log
import android.widget.FrameLayout
import androidx.core.graphics.toColorInt
import com.google.android.material.slider.LabelFormatter
import com.google.android.material.slider.Slider as MaterialSlider
import kotlin.math.roundToLong

/** Material's slider. */
class Slider(context: Context) :
    FrameLayout(context),
    SliderSpec {
    override var events = SliderEvents()

    private val slider = MaterialSlider(material(context)).apply { labelBehavior = LabelFormatter.LABEL_GONE }
    private val colors = slider.trackActiveTintList to slider.thumbTintList
    private var step = 0.0
    private var dragging = false

    /** The last value the app heard of, so a step is reported once. */
    private var last = 0.0

    private val held = HeldValue(this, 0.0, { dragging }) { value ->
        last = value
        slider.value = value.toFloat().coerceIn(slider.valueFrom, slider.valueTo)
    }

    init {
        addView(slider, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        slider.addOnChangeListener { _, value, fromUser -> if (fromUser) moved(value.toDouble()) }
        slider.addOnSliderTouchListener(
            object : MaterialSlider.OnSliderTouchListener {
                override fun onStartTrackingTouch(slider: MaterialSlider) {
                    dragging = true
                }

                override fun onStopTrackingTouch(slider: MaterialSlider) {
                    dragging = false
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
        val color = props.color?.let { ColorStateList.valueOf(it.toColorInt()) }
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

    /** [value], moved to the nearest step. */
    private fun snapped(value: Double): Double {
        if (step <= 0) return value
        val start = slider.valueFrom.toDouble()
        return (start + ((value - start) / step).roundToLong() * step).coerceAtMost(slider.valueTo.toDouble())
    }
}
