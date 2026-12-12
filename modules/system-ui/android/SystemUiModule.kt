package io.github.hyodotdev.crosstive.systemui

import io.github.hyodotdev.crosstive.Crosstive

/** The Kotlin implementation of the SystemUi module. */
class SystemUiModule : SystemUiSpec {
    override fun setBackgroundColor(color: String) {
        if (!COLOR.matches(color)) throw SystemUiError.InvalidColor()
        val background = android.graphics.Color.parseColor(color)
        Crosstive.currentActivity?.run {
            runOnUiThread { window.decorView.setBackgroundColor(background) }
        }
    }

    private companion object {
        val COLOR = Regex("#[0-9A-Fa-f]{6}")
    }
}
