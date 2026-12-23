package io.github.hyodotdev.crosstive.example

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.ViewGroup
import android.view.ViewTreeObserver
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate
import io.github.hyodotdev.crosstive.Crosstive

class MainActivity : ReactActivity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    setTheme(R.style.AppTheme)
    if (savedInstanceState != null) Crosstive.onRestored(this)
    // Native screen libraries cannot restore their fragments from a saved state.
    super.onCreate(null)
    keepStartScreenUntilFirstRender()
  }

  /**
   * The system shows its start screen until the first frame. Holding that frame back until
   * JavaScript draws leaves no blank screen between them.
   */
  private fun keepStartScreenUntilFirstRender() {
    val content = findViewById<ViewGroup>(android.R.id.content)
    content.viewTreeObserver.addOnPreDrawListener(
        object : ViewTreeObserver.OnPreDrawListener {
          override fun onPreDraw(): Boolean {
            val root = content.getChildAt(0) as? ViewGroup
            if (root == null || root.childCount == 0) return false
            content.viewTreeObserver.removeOnPreDrawListener(this)
            return true
          }
        }
    )
  }

  /** Modules receive the intent of a tap on a notification through `Crosstive.onIntent`. */
  override fun onNewIntent(intent: Intent) {
    // A link can bring back an app that Android stopped, before JavaScript asks for its first URL.
    setIntent(intent)
    super.onNewIntent(intent)
    Crosstive.onNewIntent(intent)
  }

  /** Back on the first screen leaves the app running, as Android 12 and later do by themselves. */
  override fun invokeDefaultOnBackPressed() {
    if (Build.VERSION.SDK_INT > Build.VERSION_CODES.R || !moveTaskToBack(false)) {
      super.invokeDefaultOnBackPressed()
    }
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "CrosstiveExample"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName)
}
