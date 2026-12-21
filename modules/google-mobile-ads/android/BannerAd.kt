package io.github.hyodotdev.crosstive.googlemobileads

import android.content.Context
import android.view.Gravity
import android.widget.FrameLayout
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import com.facebook.react.bridge.ReactContext
import com.google.android.libraries.ads.mobile.sdk.banner.AdSize as GoogleAdSize
import com.google.android.libraries.ads.mobile.sdk.banner.AdView
import com.google.android.libraries.ads.mobile.sdk.banner.BannerAd as GoogleBannerAd
import com.google.android.libraries.ads.mobile.sdk.banner.BannerAdEventCallback
import com.google.android.libraries.ads.mobile.sdk.banner.BannerAdRefreshCallback
import com.google.android.libraries.ads.mobile.sdk.banner.BannerAdRequest
import com.google.android.libraries.ads.mobile.sdk.common.AdLoadCallback
import com.google.android.libraries.ads.mobile.sdk.common.AdValue
import com.google.android.libraries.ads.mobile.sdk.common.LoadAdError
import io.github.hyodotdev.crosstive.Crosstive

/** A banner on Google's `AdView`, sized from the view's width. */
class BannerAd(context: Context) :
    FrameLayout(context),
    BannerAdSpec,
    StartObserver,
    DefaultLifecycleObserver {
    override var events = BannerAdEvents()
    private var props = BannerAdProps(null, null, null, null)
    private var adView: AdView? = null

    /** The width in pixels the shown banner was sized for. */
    private var loadedWidth = 0
    private var lifecycle: Lifecycle? = null
    private val resize = Runnable { reload() }

    override fun update(props: BannerAdProps) {
        if (props == this.props) return
        this.props = props
        reload()
    }

    override fun reload() {
        removeCallbacks(resize)
        destroy()
        if (props.unitId != null && isAttachedToWindow) Ads.whenStarted(this)
    }

    override fun adsStarted() = load()

    private val adaptive: Boolean
        get() = props.size.let {
            it == null || it == BannerSize.ANCHORED_ADAPTIVE || it == BannerSize.INLINE_ADAPTIVE
        }

    private fun load() {
        val unitId = props.unitId ?: return
        if (adView != null || !isAttachedToWindow || !Ads.isStarted) return
        val widthDp = (width / resources.displayMetrics.density).toInt()
        // An adaptive size needs the width React gives; `onSizeChanged` loads then.
        if (adaptive && widthDp < 1) return
        val view = AdView(context)
        addView(
            view,
            LayoutParams(
                LayoutParams.WRAP_CONTENT,
                LayoutParams.WRAP_CONTENT,
                Gravity.CENTER_HORIZONTAL or Gravity.TOP
            )
        )
        adView = view
        loadedWidth = width
        val request = BannerAdRequest.Builder(unitId, size(widthDp)).apply {
            for (keyword in props.request?.keywords.orEmpty()) addKeyword(keyword)
            props.request?.contentUrl?.let(::setContentUrl)
            Ads.extras(props.request)?.let(::setGoogleExtrasBundle)
        }.build()
        // Google calls back on a background thread; each callback moves to the main thread.
        view.loadAd(
            request,
            object : AdLoadCallback<GoogleBannerAd> {
                override fun onAdLoaded(ad: GoogleBannerAd) {
                    ad.adEventCallback = callbacks(unitId)
                    ad.bannerAdRefreshCallback = object : BannerAdRefreshCallback {
                        override fun onAdRefreshed() {
                            Ads.main.post { if (adView === view) report(ad) }
                        }
                    }
                    Ads.main.post { if (adView === view) report(ad) }
                }

                override fun onAdFailedToLoad(adError: LoadAdError) {
                    Ads.main.post { if (adView === view) events.failed(Ads.failure(unitId, adError)) }
                }
            }
        )
    }

    private fun report(ad: GoogleBannerAd) {
        val size = ad.getAdSize()
        events.loaded(AdSize(size.width.toDouble(), size.height.toDouble()))
    }

    private fun callbacks(unitId: String) = object : BannerAdEventCallback {
        override fun onAdImpression() {
            Ads.main.post { events.impression(AdUnit(unitId)) }
        }

        override fun onAdClicked() {
            Ads.main.post { events.clicked(AdUnit(unitId)) }
        }

        override fun onAdPaid(value: AdValue) {
            Ads.main.post { events.paid(Ads.revenue(unitId, value)) }
        }
    }

    private fun size(widthDp: Int): GoogleAdSize = when (props.size ?: BannerSize.ANCHORED_ADAPTIVE) {
        BannerSize.ANCHORED_ADAPTIVE -> GoogleAdSize.getLargeAnchoredAdaptiveBannerAdSize(context, widthDp)

        BannerSize.INLINE_ADAPTIVE -> props.maxHeight?.let {
            GoogleAdSize.getInlineAdaptiveBannerAdSize(widthDp, maxOf(it.toInt(), MIN_INLINE_HEIGHT))
        } ?: GoogleAdSize.getCurrentOrientationInlineAdaptiveBannerAdSize(context, widthDp)

        BannerSize.BANNER -> GoogleAdSize.BANNER

        BannerSize.LARGE_BANNER -> GoogleAdSize.LARGE_BANNER

        BannerSize.MEDIUM_RECTANGLE -> GoogleAdSize.MEDIUM_RECTANGLE
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (props.unitId == null || !Ads.isStarted) return
        if (adView == null) {
            Ads.main.post { load() }
        } else if (adaptive && w != loadedWidth) {
            // A rotation or a resize gets an ad for the new width, once it settles.
            removeCallbacks(resize)
            postDelayed(resize, RESIZE_DELAY)
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        if (lifecycle == null) {
            val activity = (context as? ReactContext)?.currentActivity ?: Crosstive.currentActivity
            lifecycle = (activity as? LifecycleOwner)?.lifecycle?.also { it.addObserver(this) }
        }
        if (adView == null) reload()
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        // React detaches a view it moves too; only a view that stays detached lets its ad go.
        Ads.main.post { if (!isAttachedToWindow) release() }
    }

    /** The activity ends: Google's banner has no pause, so it goes with it. */
    override fun onDestroy(owner: LifecycleOwner) {
        release()
    }

    private fun release() {
        destroy()
        lifecycle?.removeObserver(this)
        lifecycle = null
    }

    private fun destroy() {
        removeCallbacks(resize)
        adView?.let {
            removeView(it)
            it.destroy()
        }
        adView = null
    }

    private companion object {
        const val MIN_INLINE_HEIGHT = 32
        const val RESIZE_DELAY = 300L
    }
}
