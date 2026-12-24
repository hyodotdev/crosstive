package io.github.hyodotdev.crosstive

import android.content.Context
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.JSBundleLoader
import com.facebook.react.bridge.JSBundleLoaderDelegate
import com.facebook.react.common.annotations.UnstableReactNativeAPI
import com.facebook.react.defaults.DefaultComponentsRegistry
import com.facebook.react.defaults.DefaultReactHostDelegate
import com.facebook.react.defaults.DefaultTurboModuleManagerDelegate
import com.facebook.react.fabric.ComponentFactory
import com.facebook.react.runtime.ReactHostImpl

/**
 * The JavaScript a release build runs. The app template asks for it at every
 * start; a module such as Updates may choose another than the app's own.
 */
object JavaScriptBundle {
    /**
     * Chooses the path of the file, or null for the app's own. Called at every
     * start of JavaScript, on any thread, so set it in a module that starts
     * with the app.
     */
    @Volatile var chooser: (() -> String?)? = null

    /** The path of the file to start with, or null for the app's own. */
    val path: String? get() = chooser?.invoke()

    /** Starts JavaScript again, with the bundle that [chooser] gives then. */
    fun reload() {
        (Crosstive.applicationContext as ReactApplication).reactHost?.reload("The app asked for it")
    }

    /**
     * React Native for the app. Unlike the host of `getDefaultReactHost`, it
     * asks for the bundle at every start of JavaScript: [path] gives a file,
     * or null for the one in the app.
     */
    @OptIn(UnstableReactNativeAPI::class)
    @JvmStatic
    fun createHost(
        context: Context,
        packages: List<ReactPackage>,
        useDevSupport: Boolean,
        path: () -> String?
    ): ReactHost {
        val own = JSBundleLoader.createAssetLoader(context, "assets://index.android.bundle", true)
        val loader = object : JSBundleLoader() {
            override fun loadScript(delegate: JSBundleLoaderDelegate): String {
                val chosen = path()?.let(::createFileLoader) ?: own
                return chosen.loadScript(delegate)
            }
        }
        val host = DefaultReactHostDelegate(
            jsMainModulePath = "index",
            jsBundleLoader = loader,
            reactPackages = packages,
            turboModuleManagerDelegateBuilder = DefaultTurboModuleManagerDelegate.Builder()
        )
        val components = ComponentFactory()
        DefaultComponentsRegistry.register(components)
        return ReactHostImpl(context, host, components, true, useDevSupport)
    }
}
