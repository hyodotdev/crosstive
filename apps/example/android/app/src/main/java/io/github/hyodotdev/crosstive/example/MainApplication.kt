package io.github.hyodotdev.crosstive.example

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import io.github.hyodotdev.crosstive.JavaScriptBundle

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    JavaScriptBundle.createHost(
      context = applicationContext,
      packages =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          // add(MyReactNativePackage())
        },
      useDevSupport = BuildConfig.DEBUG,
    ) {
      if (BuildConfig.DEBUG) null else CrosstiveAppHooks.shared.jsBundleFile(this)
    }
  }

  override fun onCreate() {
    super.onCreate()
    CrosstiveAppHooks.shared.onApplicationCreate(this)
    loadReactNative(this)
  }
}
