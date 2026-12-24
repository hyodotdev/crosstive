package io.github.hyodotdev.crosstive.datepicker

import android.content.Context
import android.content.res.Configuration
import android.text.format.DateFormat
import android.util.Log
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.widget.DatePicker
import android.widget.FrameLayout
import android.widget.TimePicker
import io.github.hyodotdev.crosstive.MadeForAppearance

/**
 * The platform's calendar, or its clock for a time, in the screen. It shows the value its
 * props hold; for a date and time it shows the date and keeps the time.
 */
class DatePickerView(context: Context) :
    FrameLayout(context),
    DatePickerViewSpec,
    MadeForAppearance {
    override var events = DatePickerViewEvents()

    private var setup: PickerSetup? = null

    /** The props the widget was made for, without those it shows in place; it is made again when they change. */
    private var shown: DatePickerViewProps? = null

    /** The value on screen, with the time a calendar does not show. */
    private var value: DateText? = null

    /** The value the app holds, from the last props. */
    private var held = ""

    /** The value `changed` reported that the app has not answered yet. */
    private var reported: String? = null

    /** Whether a finger is on the widget: moving it then would fight the user. */
    private var touching = false

    /** Shows [held] again unless the app answers the report first. */
    private val answer = Runnable {
        reported = null
        showHeld()
    }
    private var calendar: DatePicker? = null
    private var clock: TimePicker? = null

    /** Set while this view moves the widget, whose listener then reports nothing. */
    private var moving = false

    override fun update(props: DatePickerViewProps) {
        // Android draws no display style and no accent color of its own.
        val key = props.copy(value = "", enabled = null, display = null, accentColor = null)
        if (key != shown) {
            val setup = try {
                PickerSetup.read(
                    props.mode,
                    props.value,
                    props.minimum,
                    props.maximum,
                    props.locale,
                    props.minuteInterval
                )
            } catch (error: DatePickerError) {
                Log.w("Crosstive", "DatePickerView: ${error.message}")
                return
            }
            this.setup = setup
            shown = key
            build(setup, props)
        }
        val enabled = props.enabled ?: true
        calendar?.isEnabled = enabled
        clock?.isEnabled = enabled

        held = props.value
        reported?.let {
            // Props sent before the app saw the report wait for the answer.
            if (props.value != it) return
            reported = null
            removeCallbacks(answer)
            return
        }
        showHeld()
    }

    override fun dispatchTouchEvent(event: MotionEvent): Boolean {
        when (event.actionMasked) {
            MotionEvent.ACTION_DOWN -> touching = true
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> touching = false
        }
        return super.dispatchTouchEvent(event)
    }

    override fun dispatchConfigurationChanged(configuration: Configuration) {
        super.dispatchConfigurationChanged(configuration)
        calendar?.let { setup?.nameHeader(it, it.context) }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        // Leaving the window dropped the wait for the app's answer.
        answer.run()
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        removeCallbacks(answer)
    }

    /** Shows [held] again if the app does not take the reported value in time. */
    private fun waitForAnswer() {
        removeCallbacks(answer)
        postDelayed(answer, ANSWER_MILLIS)
    }

    /** Moves the widget to the value the app holds, once the user lets go of it. */
    private fun showHeld() {
        val setup = setup ?: return
        if (held == value?.text(setup.mode)) return
        if (touching) return waitForAnswer()
        val next = DateText.parse(held, setup.mode)
        if (next == null) {
            Log.w("Crosstive", "DatePickerView: `value` \"$held\" is not in the form of its mode")
            return
        }
        show(setup.clamp(next))
    }

    /** Replaces the widget with one made for [setup]. */
    private fun build(setup: PickerSetup, props: DatePickerViewProps) {
        removeAllViews()
        calendar = null
        clock = null
        val styled = PickerSetup.styled(context, props.appearance, setup.locale)
        val start = setup.value
        value = start
        val widget: View = if (setup.mode == DateMode.TIME) {
            TimePicker(styled).apply {
                setIs24HourView(props.hour24 ?: DateFormat.is24HourFormat(context))
                hour = start.hour
                minute = start.minute
                setOnTimeChangedListener { _, hour, minute ->
                    chose { it.copy(hour = hour, minute = minute) }
                }
                clock = this
            }
        } else {
            DatePicker(styled).apply {
                setup.configure(this, styled)
                init(start.year, start.month - 1, start.day) { _, year, month, day ->
                    chose { it.copy(year = year, month = month + 1, day = day) }
                }
                calendar = this
            }
        }
        addView(widget, LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT, Gravity.CENTER))
    }

    private fun show(next: DateText) {
        value = next
        moving = true
        calendar?.updateDate(next.year, next.month - 1, next.day)
        clock?.let {
            it.hour = next.hour
            it.minute = next.minute
        }
        moving = false
    }

    private fun chose(change: (DateText) -> DateText) {
        if (moving) return
        val setup = setup ?: return
        val now = value ?: return
        val picked = change(now)
        // A clock, or a calendar's day with the time it keeps, can go past a bound.
        val next = setup.clamp(picked)
        if (next != picked) show(next) else value = next
        val text = next.text(setup.mode)
        reported = text
        events.changed(DateChange(text))
        waitForAnswer()
    }

    private companion object {
        /** How long the app has to answer `changed` with a new `value`: a JavaScript turn, a React commit and a hop back to the main thread take well under this. */
        const val ANSWER_MILLIS = 250L
    }
}
