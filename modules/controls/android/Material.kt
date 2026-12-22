package io.github.hyodotdev.crosstive.controls

import android.content.Context
import android.view.ContextThemeWrapper
import com.google.android.material.R
import com.google.android.material.color.DynamicColors

/** [context] with Material's theme, in the colors of the user's wallpaper from Android 12 on. */
internal fun material(context: Context): Context =
    DynamicColors.wrapContextIfAvailable(ContextThemeWrapper(context, R.style.Theme_Material3_DayNight))
