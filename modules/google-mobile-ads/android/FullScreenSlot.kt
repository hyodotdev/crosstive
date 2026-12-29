package io.github.hyodotdev.crosstive.googlemobileads

import android.app.Activity
import android.os.SystemClock
import com.google.android.libraries.ads.mobile.sdk.appopen.AppOpenAd
import com.google.android.libraries.ads.mobile.sdk.appopen.AppOpenAdEventCallback
import com.google.android.libraries.ads.mobile.sdk.common.Ad
import com.google.android.libraries.ads.mobile.sdk.common.AdLoadResult
import com.google.android.libraries.ads.mobile.sdk.common.AdRequest as GoogleAdRequest
import com.google.android.libraries.ads.mobile.sdk.common.AdValue
import com.google.android.libraries.ads.mobile.sdk.common.FullScreenContentError
import com.google.android.libraries.ads.mobile.sdk.interstitial.InterstitialAd
import com.google.android.libraries.ads.mobile.sdk.interstitial.InterstitialAdEventCallback
import com.google.android.libraries.ads.mobile.sdk.rewarded.RewardItem
import com.google.android.libraries.ads.mobile.sdk.rewarded.RewardedAd
import com.google.android.libraries.ads.mobile.sdk.rewarded.RewardedAdEventCallback
import com.google.android.libraries.ads.mobile.sdk.rewarded.ServerSideVerificationOptions
import com.google.android.libraries.ads.mobile.sdk.rewardedinterstitial.RewardedInterstitialAd
import com.google.android.libraries.ads.mobile.sdk.rewardedinterstitial.RewardedInterstitialAdEventCallback
import kotlin.coroutines.resume
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.suspendCancellableCoroutine

/** One full-screen ad that `load` holds for a unit until `show`. Used on the main thread. */
internal class FullScreenSlot private constructor(
    private val unitId: String,
    /** The number `Ads.load` gave the load of this ad. */
    val order: Int,
    private val ad: Ad
) {
    private val loadedAt = SystemClock.elapsedRealtime()

    /** What the user earned while the ad showed. */
    private var earned: AdReward? = null
    private var finish: CancellableContinuation<Result<AdReward?>>? = null

    /** Google's callbacks arrive on a background thread; each moves to the main thread. */
    private val events = object :
        InterstitialAdEventCallback,
        RewardedAdEventCallback,
        RewardedInterstitialAdEventCallback,
        AppOpenAdEventCallback {
        override fun onAdDismissedFullScreenContent() {
            Ads.main.post { end(Result.success(earned)) }
        }

        override fun onAdFailedToShowFullScreenContent(fullScreenContentError: FullScreenContentError) {
            Ads.main.post { end(Result.failure(GoogleMobileAdsError.Failed(fullScreenContentError.message))) }
        }

        override fun onAdClicked() {
            Ads.clicked.tryEmit(AdUnit(unitId))
        }

        override fun onAdPaid(value: AdValue) {
            Ads.paid.tryEmit(Ads.revenue(unitId, value))
        }
    }

    init {
        when (ad) {
            is InterstitialAd -> ad.adEventCallback = events
            is RewardedAd -> ad.adEventCallback = events
            is RewardedInterstitialAd -> ad.adEventCallback = events
            is AppOpenAd -> ad.adEventCallback = events
        }
    }

    /** Google shows an app open ad up to four hours after it loads, others one. */
    val expired: Boolean
        get() {
            val lifetime = if (ad is AppOpenAd) 4 * HOUR else HOUR
            return SystemClock.elapsedRealtime() - loadedAt >= lifetime
        }

    /** Shows the ad and waits until the user closes it. */
    suspend fun show(activity: Activity): AdReward? {
        val result = suspendCancellableCoroutine { continuation ->
            finish = continuation
            val earn = { reward: RewardItem ->
                Ads.main.post { earned = AdReward(reward.type, reward.amount.toDouble()) }
            }
            when (ad) {
                is InterstitialAd -> ad.show(activity)
                is RewardedAd -> ad.show(activity) { earn(it) }
                is RewardedInterstitialAd -> ad.show(activity) { earn(it) }
                is AppOpenAd -> ad.show(activity)
            }
        }
        return result.getOrThrow()
    }

    private fun end(result: Result<AdReward?>) {
        val continuation = finish ?: return
        finish = null
        if (continuation.isActive) continuation.resume(result)
    }

    fun destroy() {
        ad.destroy()
    }

    companion object {
        private const val HOUR = 3_600_000L

        /** Loads an ad of [format]; Google's load result arrives on a background thread. */
        suspend fun load(
            format: FullScreenFormat,
            unitId: String,
            request: AdRequest,
            order: Int
        ): FullScreenSlot {
            val built = GoogleAdRequest.Builder(unitId).apply {
                for (keyword in request.keywords.orEmpty()) addKeyword(keyword)
                request.contentUrl?.let(::setContentUrl)
                Ads.extras(request)?.let(::setGoogleExtrasBundle)
            }.build()
            val result: AdLoadResult<Ad> = when (format) {
                FullScreenFormat.INTERSTITIAL -> InterstitialAd.load(built)
                FullScreenFormat.REWARDED -> RewardedAd.load(built)
                FullScreenFormat.REWARDED_INTERSTITIAL -> RewardedInterstitialAd.load(built)
                FullScreenFormat.APP_OPEN -> AppOpenAd.load(built)
            }
            val ad = when (result) {
                is AdLoadResult.Success -> result.ad
                is AdLoadResult.Failure -> throw Ads.loadFailure(result.error)
            }
            if (request.rewardUserId != null || request.rewardCustomData != null) {
                val options = ServerSideVerificationOptions(
                    request.rewardUserId.orEmpty(),
                    request.rewardCustomData.orEmpty()
                )
                when (ad) {
                    is RewardedAd -> ad.setServerSideVerificationOptions(options)
                    is RewardedInterstitialAd -> ad.setServerSideVerificationOptions(options)
                }
            }
            return FullScreenSlot(unitId, order, ad)
        }
    }
}
