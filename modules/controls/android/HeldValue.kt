package io.github.hyodotdev.crosstive.controls

import android.view.View

/**
 * Keeps a control on the value the app holds. The control moves at once when the user changes it,
 * and moves back when the app does not take the new value.
 */
internal class HeldValue<T>(
    private val view: View,
    private var held: T,
    /** Whether the user holds the control. */
    private val isBusy: () -> Boolean = { false },
    /** Moves the control. Called only when the user does not hold it. */
    private val show: (T) -> Unit
) {
    private class Report<T>(val value: T)

    /** What the user chose that the app has not answered yet. */
    private var reported: Report<T>? = null

    private val answer = Runnable {
        reported = null
        settle()
    }

    /** The app passed [value]. */
    fun take(value: T) {
        held = value
        val report = reported
        // Props sent before the app saw the report wait for the answer.
        if (report != null && value != report.value) return
        reported = null
        view.removeCallbacks(answer)
        // Also for the answer: the options may have changed with it.
        settle()
    }

    /** The user chose [value]. */
    fun report(value: T) {
        reported = Report(value)
        waitForAnswer()
    }

    private fun settle() = if (isBusy()) waitForAnswer() else show(held)

    private fun waitForAnswer() {
        view.removeCallbacks(answer)
        view.postDelayed(answer, ANSWER_MILLIS)
    }

    private companion object {
        /**
         * How long the app has to answer: a JavaScript turn, a React commit, and a hop back to the
         * main thread take well under this.
         */
        const val ANSWER_MILLIS = 250L
    }
}
