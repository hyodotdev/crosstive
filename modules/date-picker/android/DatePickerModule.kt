package io.github.hyodotdev.crosstive.datepicker

import android.app.Activity
import android.app.AlertDialog
import android.app.Application
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.content.DialogInterface
import android.os.Bundle
import android.text.format.DateFormat
import android.view.ViewGroup
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.widget.LinearLayout
import android.widget.TextView
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext

/**
 * The Kotlin implementation of the DatePicker module: the platform's `DatePickerDialog` and
 * `TimePickerDialog`, which need no Material theme and no fragment.
 */
class DatePickerModule : DatePickerSpec {
    /** Held while a picker is open. */
    private val open = Mutex()

    /** The dialog on screen. Main thread only. */
    private var dialog: AlertDialog? = null

    override suspend fun pick(options: PickOptions): String? {
        val setup = PickerSetup.read(
            options.mode,
            options.value,
            options.minimum,
            options.maximum,
            options.locale,
            options.minuteIntervalIOS
        )
        if (!open.tryLock()) throw DatePickerError.Busy()
        try {
            return withContext(Dispatchers.Main) {
                val activity = Crosstive.currentActivity?.takeUnless { it.isFinishing || it.isDestroyed }
                    ?: throw DatePickerError.Busy()
                val context = PickerSetup.styled(activity, options.dark, setup.locale)
                val hour24 = options.hour24 ?: DateFormat.is24HourFormat(activity)
                val shown = setup.value
                val chosen = when (setup.mode) {
                    DateMode.DATE -> askDate(activity, context, setup, options)

                    DateMode.TIME -> askTime(activity, context, shown, hour24, options)

                    DateMode.DATE_TIME -> askDate(activity, context, setup, options)?.let { day ->
                        askTime(activity, context, shown, hour24, options)?.let {
                            day.copy(hour = it.hour, minute = it.minute)
                        }
                    }
                }
                chosen?.let { setup.clamp(it).text(setup.mode) }
            }
        } finally {
            open.unlock()
        }
    }

    override fun javaScriptStopped() {
        Crosstive.scope.launch(Dispatchers.Main) { dialog?.dismiss() }
    }

    private suspend fun askDate(
        activity: Activity,
        context: Context,
        setup: PickerSetup,
        options: PickOptions
    ) = ask(activity, options.title) { chose ->
        val shown = setup.value
        DatePickerDialog(
            context,
            0,
            { _, year, month, day -> chose(DateText(year, month + 1, day, 0, 0)) },
            shown.year,
            shown.month - 1,
            shown.day
        ).also {
            setup.configure(it.datePicker, context)
            label(it, options)
        }
    }

    private suspend fun askTime(
        activity: Activity,
        context: Context,
        shown: DateText,
        hour24: Boolean,
        options: PickOptions
    ) = ask(activity, options.title) { chose ->
        TimePickerDialog(
            context,
            0,
            { _, hour, minute -> chose(DateText(2001, 1, 1, hour, minute)) },
            shown.hour,
            shown.minute,
            hour24
        ).also { label(it, options) }
    }

    /** Sets the texts the app gave; the dialog stays the listener of its own buttons. */
    private fun <T> label(
        dialog: T,
        options: PickOptions
    ) where T : AlertDialog, T : DialogInterface.OnClickListener {
        // What a screen reader calls the dialog.
        options.title?.let(dialog::setTitle)
        options.confirmText?.let { dialog.setButton(DialogInterface.BUTTON_POSITIVE, it, dialog) }
        options.cancelText?.let { dialog.setButton(DialogInterface.BUTTON_NEGATIVE, it, dialog) }
    }

    /**
     * Shows the dialog [build] makes and waits until it closes, by its buttons, back, a tap
     * outside, a reload of the JavaScript, or the end of [activity]. Returns what it chose, or
     * `null`.
     */
    private suspend fun ask(
        activity: Activity,
        title: String?,
        build: ((DateText) -> Unit) -> AlertDialog
    ): DateText? {
        if (activity.isFinishing || activity.isDestroyed) return null
        return suspendCancellableCoroutine { continuation ->
            var chosen: DateText? = null
            val shown = build { chosen = it }
            val ending = Ending(activity, shown)
            activity.application.registerActivityLifecycleCallbacks(ending)
            // Android runs a button's listener before it closes the dialog.
            shown.setOnDismissListener {
                activity.application.unregisterActivityLifecycleCallbacks(ending)
                if (dialog === shown) dialog = null
                if (continuation.isActive) continuation.resume(chosen)
            }
            continuation.invokeOnCancellation { shown.dismiss() }
            dialog = shown
            shown.show()
            title?.let { showTitle(shown, it) }
        }
    }

    /** Android's own style of these dialogs hides their title, so it goes above the picker. */
    private fun showTitle(dialog: AlertDialog, title: String) {
        val frame = dialog.findViewById<ViewGroup>(android.R.id.custom) ?: return
        val picker = frame.getChildAt(0) ?: return
        val context = dialog.context
        val side = (24 * context.resources.displayMetrics.density).toInt()
        val heading = TextView(context).apply {
            setTextAppearance(android.R.style.TextAppearance_Material_Title)
            setPadding(side, side * 2 / 3, side, side * 2 / 3)
            text = title
        }
        frame.removeView(picker)
        val column = LinearLayout(context).apply { orientation = LinearLayout.VERTICAL }
        column.addView(heading)
        // The picker gives way where the screen is low.
        column.addView(picker, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT, 1f))
        frame.addView(column)
    }

    /** Closes [dialog] when [activity] ends, which would otherwise take its window without a word. */
    private class Ending(private val activity: Activity, private val dialog: AlertDialog) :
        Application.ActivityLifecycleCallbacks {
        override fun onActivityDestroyed(destroyed: Activity) {
            if (destroyed === activity) dialog.dismiss()
        }

        override fun onActivityCreated(created: Activity, state: Bundle?) = Unit

        override fun onActivityStarted(started: Activity) = Unit

        override fun onActivityResumed(resumed: Activity) = Unit

        override fun onActivityPaused(paused: Activity) = Unit

        override fun onActivityStopped(stopped: Activity) = Unit

        override fun onActivitySaveInstanceState(saved: Activity, state: Bundle) = Unit
    }
}
