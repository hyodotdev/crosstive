package io.github.hyodotdev.crosstive.example

import android.app.Application
import io.github.hyodotdev.crosstive.JavaScriptBundle

/**
 * The points where the app's own Kotlin runs. To use one, subclass this as `AppHooks` in
 * `native/android/kotlin/AppHooks.kt`, in this package, and override it.
 */
open class CrosstiveAppHooks {
  /** The app started, before React Native does. */
  open fun onApplicationCreate(application: Application) {}

  /**
   * Path of the JavaScript bundle of a release build: a downloaded update, or null for the one in
   * the app. Called at every start of JavaScript.
   */
  open fun jsBundleFile(application: Application): String? = JavaScriptBundle.path

  companion object {
    val shared: CrosstiveAppHooks = CrosstiveAppHooks()
  }
}
