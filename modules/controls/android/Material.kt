package io.github.hyodotdev.crosstive.controls

import android.content.Context
import android.view.ContextThemeWrapper
import com.google.android.material.R
import com.google.android.material.color.DynamicColors

/** A color of the spec, `#RRGGBB` or `#RRGGBBAA`, or `null` for anything else. */
internal fun parseColor(color: String): Int? {
    val digits = color.removePrefix("#").takeIf { it.length == color.length - 1 } ?: return null
    val value = digits.toLongOrNull(16) ?: return null
    return when (digits.length) {
        6 -> (value or 0xFF000000).toInt()
        8 -> ((value shr 8) or ((value and 0xFF) shl 24)).toInt()
        else -> null
    }
}

/** [context] with Material's theme, in the colors of the user's wallpaper from Android 12 on. */
internal fun material(context: Context): Context =
    DynamicColors.wrapContextIfAvailable(ContextThemeWrapper(context, R.style.Theme_Material3_DayNight))
