package io.github.hyodotdev.crosstive.storereview

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import com.google.android.gms.tasks.Task
import com.google.android.play.core.review.ReviewException
import com.google.android.play.core.review.ReviewManager
import com.google.android.play.core.review.ReviewManagerFactory
import com.google.android.play.core.review.model.ReviewErrorCode
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the StoreReview module. */
class StoreReviewModule : StoreReviewSpec {
    private val manager: ReviewManager by lazy { ReviewManagerFactory.create(Crosstive.applicationContext) }

    /** Held while Google Play is asked, so a second call does not ask again. */
    private val asking = Mutex()

    override suspend fun request() {
        if (!asking.tryLock()) {
            asking.withLock {}
            return
        }
        try {
            // Fails with busy before asking Google Play.
            visibleActivity()
            val info = manager.requestReviewFlow().await()
            // The user may have left the app while Google Play answered.
            val launched = withContext(Dispatchers.Main) { manager.launchReviewFlow(visibleActivity(), info) }
            launched.await()
        } finally {
            asking.unlock()
        }
    }

    override suspend fun openStorePage(options: StorePageOptions) {
        withContext(Dispatchers.Main) {
            val activity = visibleActivity()
            val store = page(STORE_PAGE).setPackage(PLAY_STORE)
            // Without the Play Store app, a browser opens the page on the web.
            if (!activity.show(store) && !activity.show(page(WEB_PAGE))) throw StoreReviewError.Unavailable()
        }
    }

    private suspend fun visibleActivity(): Activity = withContext(Dispatchers.Main) {
        Crosstive.currentActivity ?: throw StoreReviewError.Busy()
    }

    private fun page(address: String): Intent =
        Intent(Intent.ACTION_VIEW, Uri.parse(address + Crosstive.applicationContext.packageName))

    private fun Activity.show(intent: Intent): Boolean = try {
        startActivity(intent)
        true
    } catch (_: ActivityNotFoundException) {
        false
    }

    private suspend fun <T> Task<T>.await(): T = suspendCancellableCoroutine { continuation ->
        addOnCompleteListener { task ->
            val error = task.exception
            when {
                task.isSuccessful -> continuation.resume(task.result)
                error != null -> continuation.resumeWithException(failure(error))
                else -> continuation.resumeWithException(StoreReviewError.Failed(CANCELLED))
            }
        }
    }

    private fun failure(error: Exception): StoreReviewError {
        if (error !is ReviewException) return StoreReviewError.Failed(error.toString())
        return when (error.errorCode) {
            ReviewErrorCode.PLAY_STORE_NOT_FOUND -> StoreReviewError.Unavailable()
            ReviewErrorCode.INVALID_REQUEST -> StoreReviewError.Failed("INVALID_REQUEST")
            ReviewErrorCode.INTERNAL_ERROR -> StoreReviewError.Failed("INTERNAL_ERROR")
            else -> StoreReviewError.Failed("ReviewErrorCode ${error.errorCode}")
        }
    }

    private companion object {
        const val PLAY_STORE = "com.android.vending"
        const val STORE_PAGE = "market://details?id="
        const val WEB_PAGE = "https://play.google.com/store/apps/details?id="
        const val CANCELLED = "Google Play cancelled the request."
    }
}
