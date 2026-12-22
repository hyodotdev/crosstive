import CrosstiveRuntime
import GoogleMobileAds
import UIKit

/// A native ad laid out in code inside Google's `NativeAdView`, with every
/// part Google's policy asks for: the "Ad" badge, the AdChoices icon the SDK
/// adds, the headline, and a media view for pictures and video.
final class NativeAd: UIView, NativeAdSpec, NativeAdLoaderDelegate, NativeAdDelegate,
    StartObserver
{
    var events = NativeAdEvents()
    private var props = NativeAdProps(
        unitId: nil, layout: nil, request: nil, backgroundColor: nil, headlineColor: nil,
        bodyColor: nil, buttonColor: nil, buttonTextColor: nil, cornerRadius: nil,
        videoMuted: nil)
    private var loader: AdLoader?
    private var ad: GoogleMobileAds.NativeAd?
    /// The width the last `loaded` event measured at.
    private var reportedWidth: CGFloat = 0

    private let adView = NativeAdView()
    private let badge = UILabel()
    private let icon = UIImageView()
    private let headline = UILabel()
    private let advertiser = UILabel()
    private let body = UILabel()
    private let store = UILabel()
    private let price = UILabel()
    private let media = MediaView()
    private let button = UILabel()

    private static let padding: CGFloat = 12
    private static let gap: CGFloat = 8

    init() {
        super.init(frame: .zero)
        addSubview(adView)
        adView.isHidden = true
        badge.text = "Ad"
        badge.font = .systemFont(ofSize: 11, weight: .bold)
        badge.textAlignment = .center
        badge.textColor = .white
        badge.backgroundColor = UIColor(red: 0.98, green: 0.74, blue: 0.02, alpha: 1)
        badge.layer.cornerRadius = 3
        badge.clipsToBounds = true
        icon.contentMode = .scaleAspectFill
        icon.clipsToBounds = true
        headline.font = .systemFont(ofSize: 15, weight: .semibold)
        headline.numberOfLines = 2
        advertiser.font = .systemFont(ofSize: 12)
        body.font = .systemFont(ofSize: 13)
        store.font = .systemFont(ofSize: 12)
        price.font = .systemFont(ofSize: 12)
        media.contentMode = .scaleAspectFit
        media.clipsToBounds = true
        button.font = .systemFont(ofSize: 14, weight: .semibold)
        button.textAlignment = .center
        button.clipsToBounds = true
        // The SDK handles the taps on registered views; the button only shows.
        button.isUserInteractionEnabled = false
        for part in [badge, icon, headline, advertiser, body, store, price, media, button] {
            adView.addSubview(part)
        }
        adView.headlineView = headline
        adView.advertiserView = advertiser
        adView.bodyView = body
        adView.iconView = icon
        adView.storeView = store
        adView.priceView = price
        adView.callToActionView = button
        style()
    }

    /// The view is made in code only.
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: NativeAdProps) {
        let old = self.props
        self.props = props
        style()
        if props.unitId != old.unitId || props.request != old.request {
            reload()
        } else if props.layout != old.layout || props.cornerRadius != old.cornerRadius {
            if props.layout != old.layout, adView.nativeAd != nil, let ad { register(ad) }
            reportedWidth = 0
            setNeedsLayout()
        }
    }

    func reload() {
        destroy()
        guard props.unitId != nil, superview != nil else { return }
        Ads.shared.whenStarted(self)
    }

    func adsStarted() {
        guard loader == nil, ad == nil, let unitId = props.unitId, superview != nil else {
            return
        }
        let video = VideoOptions()
        // A change of `videoMuted` applies to the next ad: Google decides it at load.
        video.shouldStartMuted = props.videoMuted ?? true
        let aspect = NativeAdMediaAdLoaderOptions()
        aspect.mediaAspectRatio = .any
        let choices = NativeAdViewAdOptions()
        choices.preferredAdChoicesPosition = .topRightCorner
        let loader = AdLoader(
            adUnitID: unitId, rootViewController: Ads.presenter(), adTypes: [.native],
            options: [video, aspect, choices])
        loader.delegate = self
        self.loader = loader
        loader.load(Ads.shared.request(props.request))
    }

    private var small: Bool { props.layout == .small }

    private func style() {
        let radius = CGFloat(props.cornerRadius ?? 8)
        backgroundColor = color(props.backgroundColor)
        headline.textColor = color(props.headlineColor) ?? .label
        let bodyColor = color(props.bodyColor) ?? .secondaryLabel
        for label in [advertiser, body, store, price] {
            label.textColor = bodyColor
        }
        button.backgroundColor = color(props.buttonColor) ?? tintColor
        button.textColor = color(props.buttonTextColor) ?? .white
        button.layer.cornerRadius = radius
        media.layer.cornerRadius = radius
        icon.layer.cornerRadius = min(radius, 8)
    }

    override func tintColorDidChange() {
        super.tintColorDidChange()
        style()
    }

    // MARK: Layout

    /// Google serves no native ad in a view smaller than this, in points.
    private static let smallestSide: CGFloat = 32

    override func layoutSubviews() {
        super.layoutSubviews()
        adView.frame = bounds
        let height = arrange(width: bounds.width)
        if let ad, adView.nativeAd == nil, min(bounds.width, bounds.height) >= Self.smallestSide {
            register(ad)
        }
        guard let ad, abs(bounds.width - reportedWidth) >= 1, bounds.width >= 1 else { return }
        reportedWidth = bounds.width
        report(ad, height: height)
    }

    /// Places every part for `width` and returns the height they take.
    @discardableResult
    private func arrange(width: CGFloat) -> CGFloat {
        guard let ad, width >= 1 else { return 0 }
        let inner = width - 2 * Self.padding
        return small ? arrangeSmall(ad, inner) : arrangeMedium(ad, inner)
    }

    /// One row: icon, then the badge, headline and text, then the button.
    private func arrangeSmall(_ ad: GoogleMobileAds.NativeAd, _ inner: CGFloat) -> CGFloat {
        let x = Self.padding
        let top = Self.padding
        media.isHidden = true
        let iconSide: CGFloat = icon.isHidden ? 0 : 56
        icon.frame = CGRect(x: x, y: top, width: iconSide, height: iconSide)
        let buttonWidth = min(
            max(button.intrinsicContentSize.width + 24, 72), inner * 0.35)
        let textX = x + (iconSide > 0 ? iconSide + Self.gap : 0)
        let textWidth = max(inner - (textX - x) - buttonWidth - Self.gap, 0)
        body.numberOfLines = 1
        var y = top
        y = line(badgeRow: y, x: textX, width: textWidth)
        y = line(body, y: y, x: textX, width: textWidth, gap: 2)
        y = line(advertiser, y: y, x: textX, width: textWidth, gap: 2)
        store.isHidden = true
        price.isHidden = true
        let rowHeight = max(y - top, iconSide)
        button.frame = CGRect(
            x: x + inner - buttonWidth, y: top + (rowHeight - 36) / 2, width: buttonWidth,
            height: 36)
        return (top + max(rowHeight, 36) + Self.padding).rounded(.up)
    }

    /// The media on top, then icon and headline, text, and store, price and button.
    private func arrangeMedium(_ ad: GoogleMobileAds.NativeAd, _ inner: CGFloat) -> CGFloat {
        let x = Self.padding
        var y = Self.padding
        let content = ad.mediaContent
        media.isHidden = !(content.hasVideoContent || content.aspectRatio > 0)
        if !media.isHidden {
            let ratio = content.aspectRatio > 0 ? content.aspectRatio : 16 / 9
            // Google needs at least 120 by 120 points for a video.
            let height = min(max(inner / ratio, 120), inner)
            media.frame = CGRect(x: x, y: y, width: inner, height: height.rounded())
            y = media.frame.maxY + Self.gap
        }
        let iconSide: CGFloat = icon.isHidden ? 0 : 40
        icon.frame = CGRect(x: x, y: y, width: iconSide, height: iconSide)
        let textX = x + (iconSide > 0 ? iconSide + Self.gap : 0)
        let textWidth = inner - (textX - x)
        var textY = line(badgeRow: y, x: textX, width: textWidth)
        textY = line(advertiser, y: textY, x: textX, width: textWidth, gap: 2)
        y = max(textY, y + iconSide)
        body.numberOfLines = 3
        y = line(body, y: y, x: x, width: inner, gap: Self.gap)
        store.isHidden = ad.store?.isEmpty ?? true
        price.isHidden = ad.price?.isEmpty ?? true
        let buttonWidth = min(max(button.intrinsicContentSize.width + 32, 96), inner * 0.5)
        let rowY = y + Self.gap
        button.frame = CGRect(
            x: x + inner - buttonWidth, y: rowY, width: buttonWidth, height: 40)
        let infoWidth = max(inner - buttonWidth - Self.gap, 0)
        var infoX = x
        for label in [store, price] where !label.isHidden {
            let size = label.sizeThatFits(CGSize(width: infoWidth, height: 40))
            let labelWidth = min(size.width, x + infoWidth - infoX)
            label.frame = CGRect(
                x: infoX, y: rowY + (40 - size.height) / 2, width: max(labelWidth, 0),
                height: size.height)
            infoX += labelWidth + Self.gap
        }
        return (rowY + 40 + Self.padding).rounded(.up)
    }

    /// The badge and the headline after it, from `y`; returns the bottom.
    private func line(badgeRow y: CGFloat, x: CGFloat, width: CGFloat) -> CGFloat {
        badge.frame = CGRect(x: x, y: y + 2, width: 22, height: 16)
        let headlineX = x + 22 + 6
        let size = headline.sizeThatFits(CGSize(width: max(width - 28, 0), height: .infinity))
        headline.frame = CGRect(x: headlineX, y: y, width: max(width - 28, 0), height: size.height)
        return y + max(size.height, 20)
    }

    /// `label` below `y` with `gap`, unless it is hidden; returns the bottom.
    private func line(_ label: UILabel, y: CGFloat, x: CGFloat, width: CGFloat, gap: CGFloat)
        -> CGFloat
    {
        guard !label.isHidden else { return y }
        let size = label.sizeThatFits(CGSize(width: width, height: .infinity))
        label.frame = CGRect(x: x, y: y + gap, width: width, height: size.height)
        return label.frame.maxY
    }

    private func report(_ ad: GoogleMobileAds.NativeAd, height: CGFloat) {
        let content = ad.mediaContent
        events.loaded(
            NativeAdContent(
                headline: ad.headline ?? "", advertiser: ad.advertiser,
                hasVideo: content.hasVideoContent,
                mediaAspectRatio: Double(content.aspectRatio), height: Double(height)))
    }

    // MARK: Lifecycle

    override func willMove(toSuperview newSuperview: UIView?) {
        super.willMove(toSuperview: newSuperview)
        if newSuperview == nil { destroy() }
    }

    override func didMoveToSuperview() {
        super.didMoveToSuperview()
        if superview != nil && ad == nil && loader == nil { reload() }
    }

    private func destroy() {
        loader?.delegate = nil
        loader = nil
        ad?.delegate = nil
        adView.nativeAd = nil
        adView.mediaView = nil
        adView.isHidden = true
        ad = nil
        reportedWidth = 0
    }

    // MARK: Google's callbacks

    func adLoader(_ adLoader: AdLoader, didReceive nativeAd: GoogleMobileAds.NativeAd) {
        guard adLoader === loader else { return }
        loader = nil
        nativeAd.delegate = self
        nativeAd.rootViewController = Ads.presenter()
        headline.text = nativeAd.headline
        show(advertiser, nativeAd.advertiser)
        show(body, nativeAd.body)
        show(store, nativeAd.store)
        show(price, nativeAd.price)
        button.text = nativeAd.callToAction
        button.isHidden = nativeAd.callToAction?.isEmpty ?? true
        icon.image = nativeAd.icon?.image
        icon.isHidden = icon.image == nil
        media.mediaContent = nativeAd.mediaContent
        ad = nativeAd
        adView.isHidden = false
        reportedWidth = bounds.width
        report(nativeAd, height: arrange(width: bounds.width))
        setNeedsLayout()
    }

    /// Hands the ad to Google's view, which registers the asset views set before. Google checks
    /// their places at once, so `layoutSubviews` waits for the app to give the view its height.
    private func register(_ nativeAd: GoogleMobileAds.NativeAd) {
        // Small has no media view: Google's small template has none either.
        adView.mediaView = small ? nil : media
        adView.nativeAd = nativeAd
    }

    private func show(_ label: UILabel, _ text: String?) {
        label.text = text
        label.isHidden = text?.isEmpty ?? true
    }

    func adLoader(_ adLoader: AdLoader, didFailToReceiveAdWithError error: any Error) {
        guard adLoader === loader else { return }
        loader = nil
        events.failed(Ads.failure(adLoader.adUnitID, error))
    }

    func nativeAdDidRecordImpression(_ nativeAd: GoogleMobileAds.NativeAd) {
        events.impression(AdUnit(unitId: props.unitId ?? ""))
    }

    func nativeAdDidRecordClick(_ nativeAd: GoogleMobileAds.NativeAd) {
        events.clicked(AdUnit(unitId: props.unitId ?? ""))
    }

    func nativeAd(_ nativeAd: GoogleMobileAds.NativeAd, didRecordPaidEventWith value: AdValue) {
        events.paid(Ads.revenue(props.unitId ?? "", value))
    }
}
