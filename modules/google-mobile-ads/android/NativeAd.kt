package io.github.hyodotdev.crosstive.googlemobileads

import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.Outline
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.text.TextUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.facebook.react.common.assets.ReactFontManager
import com.google.android.libraries.ads.mobile.sdk.common.AdValue
import com.google.android.libraries.ads.mobile.sdk.common.VideoOptions
import com.google.android.libraries.ads.mobile.sdk.nativead.MediaView
import com.google.android.libraries.ads.mobile.sdk.nativead.NativeAd as GoogleNativeAd
import com.google.android.libraries.ads.mobile.sdk.nativead.NativeAdEventCallback
import com.google.android.libraries.ads.mobile.sdk.nativead.NativeAdLoadResult
import com.google.android.libraries.ads.mobile.sdk.nativead.NativeAdLoader
import com.google.android.libraries.ads.mobile.sdk.nativead.NativeAdRequest
import com.google.android.libraries.ads.mobile.sdk.nativead.NativeAdView
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.job
import kotlinx.coroutines.launch

/**
 * A native ad laid out in code inside Google's `NativeAdView`, with every part Google's policy
 * asks for: the "Ad" badge, the AdChoices icon the SDK adds, the headline, and a media view for
 * pictures and video.
 */
class NativeAd(context: Context) :
    FrameLayout(context),
    NativeAdSpec,
    StartObserver {
    override var events = NativeAdEvents()
    private var props =
        NativeAdProps(null, null, null, null, null, null, null, null, null, null, null, null, null, null)
    private var loading: Job? = null
    private var ad: GoogleNativeAd? = null

    /** The width in pixels the last `loaded` event measured at. */
    private var reportedWidth = 0

    private val adView = NativeAdView(context)
    private val badge = text()
    private val icon = ImageView(context)
    private val headline = text()
    private val advertiser = text()
    private val body = text()
    private val store = text()
    private val price = text()
    private val media = MediaView(context)
    private val button = text()
    private val buttonBackground = GradientDrawable()
    private val badgeBackground = GradientDrawable()
    private var radius = dp(DEFAULT_RADIUS)

    init {
        addView(adView, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT))
        adView.visibility = INVISIBLE
        badge.gravity = Gravity.CENTER
        badge.background = badgeBackground
        icon.scaleType = ImageView.ScaleType.CENTER_CROP
        icon.clipToOutline = true
        media.clipToOutline = true
        val rounded = object : ViewOutlineProvider() {
            override fun getOutline(view: View, outline: Outline) {
                val corner = if (view === icon) minOf(radius, dp(12.0)) else radius
                outline.setRoundRect(0, 0, view.width, view.height, corner)
            }
        }
        icon.outlineProvider = rounded
        media.outlineProvider = rounded
        button.gravity = Gravity.CENTER
        button.background = buttonBackground
        button.maxLines = 1
        adView.headlineView = headline
        adView.advertiserView = advertiser
        adView.bodyView = body
        adView.iconView = icon
        adView.storeView = store
        adView.priceView = price
        adView.callToActionView = button
        style()
    }

    override fun update(props: NativeAdProps) {
        val old = this.props
        this.props = props
        style()
        if (props.unitId != old.unitId || props.request != old.request) {
            reload()
        } else if (
            props.layout != old.layout ||
            props.badgeText != old.badgeText ||
            props.fontFamily != old.fontFamily ||
            props.headlineFontFamily != old.headlineFontFamily
        ) {
            ad?.let(::show)
        }
    }

    override fun reload() {
        destroy()
        if (props.unitId != null && isAttachedToWindow) Ads.whenStarted(this)
    }

    override fun adsStarted() {
        val unitId = props.unitId ?: return
        if (loading != null || ad != null || !isAttachedToWindow) return
        val request = NativeAdRequest.Builder(unitId, listOf(GoogleNativeAd.NativeAdType.NATIVE)).apply {
            for (keyword in props.request?.keywords.orEmpty()) addKeyword(keyword)
            props.request?.contentUrl?.let(::setContentUrl)
            Ads.extras(props.request)?.let(::setGoogleExtrasBundle)
            // A change of `videoMuted` applies to the next ad: Google decides it at load.
            setVideoOptions(VideoOptions.Builder().setStartMuted(props.videoMuted ?: true).build())
            setMediaAspectRatio(GoogleNativeAd.NativeMediaAspectRatio.ANY)
        }.build()
        loading = Crosstive.scope.launch(Dispatchers.Main) {
            val result = NativeAdLoader.load(request)
            // A reload or a removal while it loaded wants nothing from this load.
            val current = loading === coroutineContext.job
            if (current) loading = null
            when (result) {
                is NativeAdLoadResult.NativeAdSuccess ->
                    if (current) received(result.ad) else result.ad.destroy()

                is NativeAdLoadResult.Failure ->
                    if (current) events.failed(Ads.failure(unitId, result.error))

                // The request asks for native ads only.
                else -> Unit
            }
        }
    }

    private fun received(nativeAd: GoogleNativeAd) {
        val unitId = props.unitId.orEmpty()
        nativeAd.adEventCallback = object : NativeAdEventCallback {
            override fun onAdImpression() {
                Ads.main.post { events.impressionRecorded(AdUnit(unitId)) }
            }

            override fun onAdClicked() {
                Ads.main.post { events.clicked(AdUnit(unitId)) }
            }

            override fun onAdPaid(value: AdValue) {
                Ads.main.post { events.paid(Ads.revenue(unitId, value)) }
            }
        }
        headline.text = nativeAd.headline
        advertiser.text = nativeAd.advertiser
        body.text = nativeAd.body
        store.text = nativeAd.store
        price.text = nativeAd.price
        button.text = nativeAd.callToAction
        icon.setImageDrawable(nativeAd.icon?.drawable)
        media.mediaContent = nativeAd.mediaContent
        ad = nativeAd
        show(nativeAd)
    }

    /** Lays the parts out for the layout, registers them, and reports the height. */
    private fun show(nativeAd: GoogleNativeAd) {
        val content = nativeAd.mediaContent
        // Google requires the video of an ad to show, but only recommends its picture.
        val video = content.hasVideoContent
        val hasMedia = video || layout != NativeAdLayout.SMALL
        media.visibility = if (video || (hasMedia && content.aspectRatio > 0f)) VISIBLE else GONE
        val buttonPadding = dp(if (layout == NativeAdLayout.ROW && !video) 10.0 else 16.0).toInt()
        button.setPadding(buttonPadding, 0, buttonPadding, 0)
        button.maxWidth = Int.MAX_VALUE
        icon.visibility = if (icon.drawable == null) GONE else VISIBLE
        for (label in listOf(advertiser, body, store, price, button)) {
            label.visibility = if (label.text.isNullOrEmpty()) GONE else VISIBLE
        }
        headline.maxLines = if (layout == NativeAdLayout.CARD) 1 else 2
        adView.removeAllViews()
        for (part in listOf(badge, icon, headline, advertiser, body, store, price, media, button)) {
            (part.parent as? ViewGroup)?.removeView(part)
        }
        adView.addView(
            when (layout) {
                NativeAdLayout.SMALL -> if (video) besideVideo() else small()
                NativeAdLayout.MEDIUM -> medium()
                NativeAdLayout.ROW -> if (video) besideVideo() else row()
                NativeAdLayout.CARD -> card()
            }
        )
        adView.registerNativeAd(nativeAd, if (hasMedia) media else null)
        adView.visibility = VISIBLE
        reportedWidth = 0
        report()
    }

    /**
     * One row: icon, then the headline over one line of text with the badge at its end, then the
     * picture and the button.
     */
    private fun row(): View {
        val padding = dp(PADDING).toInt()
        val gap = dp(GAP).toInt()
        val side = dp(48.0).toInt()
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(padding, padding, padding, padding)
            minimumHeight = side + 2 * padding
        }
        val second = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL or Gravity.END
        }
        body.maxLines = 1
        second.addView(body, LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
        second.addView(
            badge,
            LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, dp(20.0).toInt()).apply {
                marginStart = gap
            }
        )
        val column = stacked(headline, second)
        second.setPadding(0, dp(2.0).toInt(), 0, 0)
        button.maxWidth = dp(104.0).toInt()
        row.addView(icon, LinearLayout.LayoutParams(side, side).apply { marginEnd = gap })
        row.addView(column, LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
        row.addView(media, LinearLayout.LayoutParams(side, side).apply { marginStart = gap })
        row.addView(
            button,
            LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, dp(32.0).toInt()).apply {
                marginStart = gap
            }
        )
        return row
    }

    /** The video, and beside it the icon, headline, one line of text and badge over the button. */
    private fun besideVideo(): View {
        val padding = dp(PADDING).toInt()
        val side = dp(MIN_MEDIA).toInt()
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(padding, padding, padding, padding)
        }
        body.maxLines = 1
        val column = stacked(names(body, 40.0))
        column.addView(View(context), LinearLayout.LayoutParams(0, 0, 1f))
        column.addView(
            button,
            LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, dp(36.0).toInt())
        )
        row.addView(
            media,
            LinearLayout.LayoutParams(side, side).apply { marginEnd = dp(GAP).toInt() }
        )
        row.addView(column, LinearLayout.LayoutParams(0, side, 1f))
        return row
    }

    /** Icon, headline, advertiser and badge, then text, the media, and a wide button. */
    private fun card(): View {
        val padding = dp(PADDING).toInt()
        val column = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(padding, padding, padding, padding)
        }
        column.addView(names(advertiser, 44.0), line())
        body.maxLines = 2
        for ((view, height) in listOf(
            body to LayoutParams.WRAP_CONTENT,
            media to dp(180.0).toInt(),
            button to dp(40.0).toInt()
        )) {
            column.addView(
                view,
                LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, height).apply {
                    topMargin = dp(GAP).toInt()
                }
            )
        }
        return column
    }

    /** The icon, two lines beside it, and the badge at the end, all on one middle line. */
    private fun names(second: View, iconSide: Double): LinearLayout {
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val side = dp(iconSide).toInt()
        val gap = dp(GAP).toInt()
        row.addView(icon, LinearLayout.LayoutParams(side, side).apply { marginEnd = gap })
        row.addView(stacked(headline, second), LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
        row.addView(
            badge,
            LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, dp(20.0).toInt()).apply {
                marginStart = gap
            }
        )
        return row
    }

    /** One row: icon, then the badge, headline and text, then the button. */
    private fun small(): View {
        val padding = dp(PADDING).toInt()
        val row = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(padding, padding, padding, padding)
        }
        val side = dp(56.0).toInt()
        row.addView(icon, LinearLayout.LayoutParams(side, side).apply { marginEnd = dp(GAP).toInt() })
        body.maxLines = 1
        row.addView(
            stacked(headlineRow(), body, advertiser),
            LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
        )
        row.addView(
            button,
            LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, dp(36.0).toInt()).apply {
                marginStart = dp(GAP).toInt()
            }
        )
        return row
    }

    /** The media on top, then icon and headline, text, and store, price and button. */
    private fun medium(): View {
        val padding = dp(PADDING).toInt()
        val column = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(padding, padding, padding, padding)
        }
        column.addView(
            media,
            LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, mediaHeight(width)).apply {
                bottomMargin = dp(GAP).toInt()
            }
        )
        val top = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
        val side = dp(40.0).toInt()
        top.addView(icon, LinearLayout.LayoutParams(side, side).apply { marginEnd = dp(GAP).toInt() })
        top.addView(
            stacked(headlineRow(), advertiser),
            LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f)
        )
        column.addView(top)
        body.maxLines = 3
        column.addView(
            body,
            LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply {
                topMargin = dp(GAP).toInt()
            }
        )
        val bottom = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        bottom.addView(
            store,
            LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT)
        )
        bottom.addView(
            price,
            LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT).apply {
                marginStart = dp(GAP).toInt()
            }
        )
        bottom.addView(View(context), LinearLayout.LayoutParams(0, 0, 1f))
        bottom.addView(button, LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, dp(40.0).toInt()))
        column.addView(
            bottom,
            LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT).apply {
                topMargin = dp(GAP).toInt()
            }
        )
        return column
    }

    /** Lines under each other. A part keeps the size of its last layout unless it gets a new one. */
    private fun stacked(vararg parts: View) = LinearLayout(context).apply {
        orientation = LinearLayout.VERTICAL
        for (part in parts) addView(part, line())
    }

    private fun line() = LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT)

    private fun headlineRow(): View {
        val row = LinearLayout(context).apply { orientation = LinearLayout.HORIZONTAL }
        row.addView(
            badge,
            LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, dp(16.0).toInt()).apply {
                marginEnd = dp(6.0).toInt()
                topMargin = dp(2.0).toInt()
            }
        )
        row.addView(headline, LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f))
        return row
    }

    /** The media's height at [width] pixels: Google needs at least 120 by 120 for a video. */
    private fun mediaHeight(width: Int): Int {
        val inner = width - 2 * dp(PADDING)
        if (inner <= 0f) return dp(MIN_MEDIA).toInt()
        val ratio = ad?.mediaContent?.aspectRatio?.takeIf { it > 0f } ?: (16f / 9f)
        return (inner / ratio).coerceIn(dp(MIN_MEDIA), inner).toInt()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        if (layout == NativeAdLayout.MEDIUM) {
            (media.layoutParams as? LinearLayout.LayoutParams)?.let {
                it.height = mediaHeight(w)
                media.layoutParams = it
            }
        }
        if (ad != null && w != reportedWidth) Ads.main.post { report() }
    }

    /** Measures the height the ad needs at the view's width and reports it. */
    private fun report() {
        val ad = ad ?: return
        if (width <= 0 || width == reportedWidth) return
        reportedWidth = width
        adView.measure(
            MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
            MeasureSpec.makeMeasureSpec(0, MeasureSpec.UNSPECIFIED)
        )
        val content = ad.mediaContent
        events.loaded(
            NativeAdContent(
                headline = ad.headline.orEmpty(),
                advertiser = ad.advertiser,
                hasVideo = content.hasVideoContent,
                mediaAspectRatio = content.aspectRatio.toDouble().takeIf { it > 0 },
                height = adView.measuredHeight / resources.displayMetrics.density.toDouble()
            )
        )
    }

    private val layout get() = props.layout ?: NativeAdLayout.MEDIUM

    /** Whether the badge is an outline at the end of its line. */
    private val badgeAtEnd get() = layout == NativeAdLayout.ROW || layout == NativeAdLayout.CARD

    private fun style() {
        val card = layout == NativeAdLayout.CARD
        font(headline, if (card) 16f else 15f, bold = true)
        font(body, if (card) 14f else 13f)
        for (label in listOf(advertiser, store, price)) font(label, 12f)
        font(button, if (layout == NativeAdLayout.ROW) 13f else 14f, bold = true)
        font(badge, 11f, bold = true)
        media.imageScaleType =
            if (badgeAtEnd) ImageView.ScaleType.CENTER_CROP else ImageView.ScaleType.FIT_CENTER
        radius = dp(props.cornerRadius ?: DEFAULT_RADIUS)
        setBackgroundColor(color(props.backgroundColor) ?: Color.TRANSPARENT)
        headline.setTextColor(
            color(props.headlineColor) ?: themeColor(android.R.attr.textColorPrimary, Color.BLACK)
        )
        val bodyColor = color(props.bodyColor) ?: themeColor(android.R.attr.textColorSecondary, Color.DKGRAY)
        for (label in listOf(advertiser, body, store, price)) label.setTextColor(bodyColor)
        styleBadge(color(props.badgeColor) ?: if (badgeAtEnd) bodyColor else BADGE_COLOR)
        buttonBackground.setColor(
            color(props.buttonColor) ?: themeColor(android.R.attr.colorAccent, DEFAULT_BUTTON)
        )
        buttonBackground.cornerRadius = radius
        button.setTextColor(color(props.buttonTextColor) ?: Color.WHITE)
        icon.invalidateOutline()
        media.invalidateOutline()
    }

    /** White on [color], or an outline in it. */
    private fun styleBadge(color: Int) {
        badge.text = props.badgeText ?: "Ad"
        badge.setTextColor(if (badgeAtEnd) color else Color.WHITE)
        badgeBackground.setColor(if (badgeAtEnd) Color.TRANSPARENT else color)
        badgeBackground.setStroke(if (badgeAtEnd) dp(1.0).toInt() else 0, color)
        badgeBackground.cornerRadius = dp(if (badgeAtEnd) 6.0 else 3.0)
        val side = dp(if (badgeAtEnd) 6.0 else 4.0).toInt()
        badge.setPadding(side, 0, side, 0)
    }

    /** The font the props name, which React Native finds in `assets/fonts`, else the system's. */
    private fun font(label: TextView, size: Float, bold: Boolean = false) {
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, size)
        val headline = props.headlineFontFamily.takeIf { bold }
        val style = if (bold && headline == null) Typeface.BOLD else Typeface.NORMAL
        label.typeface = (headline ?: props.fontFamily)
            ?.let { ReactFontManager.getInstance().getTypeface(it, style, context.assets) }
            ?: if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
    }

    private fun themeColor(attribute: Int, fallback: Int): Int {
        val value = TypedValue()
        if (!context.theme.resolveAttribute(attribute, value, true)) return fallback
        return if (value.resourceId != 0) context.getColor(value.resourceId) else value.data
    }

    private fun text() = TextView(context).apply { ellipsize = TextUtils.TruncateAt.END }

    private fun dp(value: Double) = (value * resources.displayMetrics.density).toFloat()

    override fun onConfigurationChanged(configuration: Configuration) {
        super.onConfigurationChanged(configuration)
        // The colors that the app did not set are the theme's.
        style()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        Ads.releaseOnRemoval(this) { destroy() }
        if (ad == null && loading == null) reload()
    }

    private fun destroy() {
        loading?.cancel()
        loading = null
        adView.visibility = INVISIBLE
        ad?.let {
            it.adEventCallback = null
            it.destroy()
        }
        ad = null
        reportedWidth = 0
    }

    private companion object {
        const val BADGE_COLOR = 0xFFFBBC04.toInt()
        const val DEFAULT_BUTTON = 0xFF1A73E8.toInt()
        const val DEFAULT_RADIUS = 8.0
        const val PADDING = 12.0
        const val GAP = 8.0
        const val MIN_MEDIA = 120.0

        /** `#RRGGBB` or `#RRGGBBAA` as a color, or `null` for anything else. */
        fun color(text: String?): Int? {
            if (text == null || !text.startsWith('#')) return null
            val digits = text.substring(1)
            if (digits.length != 6 && digits.length != 8) return null
            val value = digits.toLongOrNull(16) ?: return null
            val rgba = if (digits.length == 6) value shl 8 or 0xFF else value
            return ((rgba and 0xFF) shl 24 or (rgba ushr 8)).toInt()
        }
    }
}
