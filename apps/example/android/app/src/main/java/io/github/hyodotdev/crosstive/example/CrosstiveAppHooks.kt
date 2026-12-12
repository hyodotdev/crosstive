package io.github.hyodotdev.crosstive.example

import android.app.Application

/**
 * The points where the app's own Kotlin runs. To use one, subclass this as `AppHooks` in
 * `native/android/kotlin/AppHooks.kt`, in this package, and override it.
 */
open class CrosstiveAppHooks {
  /** The app started, before React Native does. */
  open fun onApplicationCreate(application: Application) {}

  /** Path of the JavaScript bundle of a release build, or null for the one in the app. */
  open fun jsBundleFile(application: Application): String? = null

  companion object {
    val shared: CrosstiveAppHooks = CrosstiveAppHooks()
  }
}
