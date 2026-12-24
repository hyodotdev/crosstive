package io.github.hyodotdev.crosstive.webviews

import android.annotation.SuppressLint
import android.webkit.WebView as SystemWebView
import androidx.webkit.ProfileStore
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import java.util.UUID

/** Profiles of web views that keep nothing. Main thread only. */
@SuppressLint("RequiresFeature")
internal object PrivateProfiles {
    private const val PREFIX = "crosstive-private-"
    private var isClean = false

    /** Gives [web] a profile of its own and returns its name, or `null` where the web view has none. */
    fun open(web: SystemWebView): String? {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.MULTI_PROFILE)) return null
        val store = ProfileStore.getInstance()
        if (!isClean) {
            // Android deletes only a profile this run of the app has not used.
            store.allProfileNames.filter { it.startsWith(PREFIX) }.forEach(store::deleteProfile)
            isClean = true
        }
        val name = PREFIX + UUID.randomUUID()
        store.getOrCreateProfile(name)
        WebViewCompat.setProfile(web, name)
        return name
    }

    /** Forgets what the pages of the profile [name] kept. */
    fun empty(name: String) {
        val profile = ProfileStore.getInstance().getProfile(name) ?: return
        profile.cookieManager.removeAllCookies(null)
        profile.webStorage.deleteAllData()
    }
}
