package io.github.hyodotdev.crosstive.appleauthentication

import android.app.Activity
import android.app.Application
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.browser.auth.AuthTabIntent
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.browser.customtabs.CustomTabsService
import io.github.hyodotdev.crosstive.Crosstive
import java.util.UUID
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine

/** Apple's page in the browser, until it goes to the app's URL. Used on the main thread only. */
internal class SignInPage {
    private val application get() = Crosstive.applicationContext as Application

    private var shown: Shown? = null

    /** Opens [url] and returns the URL below [appUrl] it went to, or `null` when the user closed it. */
    suspend fun open(url: Uri, appUrl: Uri): Uri? {
        if (shown != null) throw AppleAuthenticationError.Busy()
        val activity = Crosstive.currentActivity ?: throw AppleAuthenticationError.Busy()
        val usual = CustomTabsClient.getPackageName(application, emptyList())
        val direct = (activity as? ComponentActivity)?.let { authTabBrowser(usual) }
        return if (direct != null) {
            authTab(activity, direct, url, appUrl)
        } else {
            customTab(activity, usual, url, appUrl)
        }
    }

    fun close() {
        shown?.finish(null)
    }

    /**
     * A browser that hands the answer to this app alone: the user's own, or another one on the
     * device. Without it Android asks which app opens the URL, and another app can claim the scheme.
     */
    private fun authTabBrowser(usual: String?): String? {
        val others = application.packageManager
            .queryIntentServices(Intent(CustomTabsService.ACTION_CUSTOM_TABS_CONNECTION), 0)
            .map { it.serviceInfo.packageName }
        return (listOfNotNull(usual) + others).firstOrNull {
            CustomTabsClient.isAuthTabSupported(application, it)
        }
    }

    private suspend fun authTab(activity: ComponentActivity, browser: String, url: Uri, appUrl: Uri): Uri? {
        val tab = AuthTabIntent.Builder().build()
        tab.intent.setPackage(browser)
        return show(activity, endsOnReturn = false) { page ->
            val launcher = activity.activityResultRegistry.register(
                "crosstive-apple-authentication-${UUID.randomUUID()}",
                AuthTabIntent.AuthenticateUserResultContract()
            ) { result ->
                when (result.resultCode) {
                    AuthTabIntent.RESULT_OK -> page.finish(result.resultUri)

                    AuthTabIntent.RESULT_CANCELED -> page.finish(null)

                    else -> page.fail(
                        AppleAuthenticationError.Failed(
                            "The browser ended the sign-in with result ${result.resultCode}."
                        )
                    )
                }
            }
            page.onEnd(launcher::unregister)
            tab.launch(launcher, url, appUrl.scheme.orEmpty())
        }
    }

    /** Without Auth Tab the answer reaches the app as an intent, which the app must handle. */
    private suspend fun customTab(activity: Activity, browser: String?, url: Uri, appUrl: Uri): Uri? {
        val opens = Intent(Intent.ACTION_VIEW, appUrl)
            .addCategory(Intent.CATEGORY_BROWSABLE)
            .setPackage(application.packageName)
            .resolveActivity(application.packageManager)
        if (opens == null) {
            throw AppleAuthenticationError.NotConfigured(
                "The app does not open $appUrl. Add \"${appUrl.scheme}\" to `scheme` in crosstive.json."
            )
        }
        return show(activity, endsOnReturn = true) { page ->
            var launched = false
            // Intents that came before this sign-in are not its answer.
            val stop = Crosstive.onIntent { intent ->
                val data = intent.data
                if (launched && data != null && data.isAt(appUrl)) page.finish(data)
            }
            page.onEnd(stop)
            if (browser == null) {
                activity.startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
            } else {
                val tab = CustomTabsIntent.Builder().build()
                tab.intent.setPackage(browser)
                tab.launchUrl(activity, url)
            }
            launched = true
        }
    }

    /** Waits for the answer. When [endsOnReturn], the user coming back to the app answers `null`. */
    private suspend fun show(activity: Activity, endsOnReturn: Boolean, launch: (Shown) -> Unit): Uri? =
        suspendCancellableCoroutine { continuation ->
            val page = Shown(activity, endsOnReturn, continuation)
            shown = page
            application.registerActivityLifecycleCallbacks(page)
            continuation.invokeOnCancellation {
                Crosstive.scope.launch(Dispatchers.Main) { page.finish(null) }
            }
            try {
                launch(page)
            } catch (_: ActivityNotFoundException) {
                page.fail(AppleAuthenticationError.Unavailable())
            } catch (error: RuntimeException) {
                // Such as a browser whose screen this app may not open.
                page.fail(AppleAuthenticationError.Failed(error.toString()))
            }
        }

    private inner class Shown(
        private val opener: Activity,
        private val endsOnReturn: Boolean,
        private val continuation: CancellableContinuation<Uri?>
    ) : Application.ActivityLifecycleCallbacks {
        private val cleanups = mutableListOf<() -> Unit>()
        private var ended = false
        private var left = false

        fun onEnd(cleanup: () -> Unit) {
            cleanups += cleanup
        }

        fun finish(answer: Uri?) = end { continuation.resume(answer) }

        fun fail(error: AppleAuthenticationError) = end { continuation.resumeWithException(error) }

        private fun end(answer: () -> Unit) {
            if (ended) return
            ended = true
            application.unregisterActivityLifecycleCallbacks(this)
            for (cleanup in cleanups) cleanup()
            if (shown === this) shown = null
            if (continuation.isActive) answer()
        }

        override fun onActivityPaused(activity: Activity) {
            if (activity === opener) left = true
        }

        override fun onActivityResumed(activity: Activity) {
            if (left && endsOnReturn) finish(null)
        }

        override fun onActivityDestroyed(activity: Activity) {
            // Its result registry goes with it, and the template restores no state.
            if (activity === opener && !endsOnReturn) {
                fail(AppleAuthenticationError.Failed("The app's screen closed while Apple's page was open."))
            }
        }

        override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit

        override fun onActivityStarted(activity: Activity) = Unit

        override fun onActivityStopped(activity: Activity) = Unit

        override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
    }
}

/** Whether this URL is [appUrl], or below its path, with any query. */
private fun Uri.isAt(appUrl: Uri): Boolean = scheme.equals(appUrl.scheme, ignoreCase = true) &&
    host.orEmpty().equals(appUrl.host.orEmpty(), ignoreCase = true) &&
    path.orEmpty().startsWith(appUrl.path.orEmpty())
