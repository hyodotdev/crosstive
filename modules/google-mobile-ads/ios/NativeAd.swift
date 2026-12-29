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
        bodyColor: nil, buttonColor: nil, buttonTextColor: nil, badgeText: nil, badgeColor: nil,
        fontFamily: nil, headlineFontFamily: nil, cornerRadius: nil, videoMuted: nil)
    private var loader: AdLoader?
    private var ad: GoogleMobileAds.NativeAd?
    /// The width the last `loaded` event measured at.
    private var reportedWidth: CGFloat = 0

    private let adView = NativeAdView()
    private let badge = Badge()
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
        badge.textAlignment = .center
        icon.contentMode = .scaleAspectFill
        icon.clipsToBounds = true
        media.clipsToBounds = true
        button.textAlignment = .center
        button.clipsToBounds = true
        // The SDK handles the taps on registered views; the button only shows.
        button.isUserInteractionEnabled = false
        for part in [badge, icon, headline, advertiser, body, store, price, media, button] {
            adView.addSubview(part)
        }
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
        } else if props.layout != old.layout || props.badgeText != old.badgeText
            || props.fontFamily != old.fontFamily
            || props.headlineFontFamily != old.headlineFontFamily
        {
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

    private var layout: NativeAdLayout { props.layout ?? .medium }
    /// Whether the badge is an outline at the end of its line.
    private var badgeAtEnd: Bool { layout == .row || layout == .card }
    /// Small and Row put a video beside the rest, at the size Google asks for.
    private func videoBeside(_ content: MediaContent) -> Bool {
        content.hasVideoContent && (layout == .small || layout == .row)
    }

    private func style() {
        let radius = CGFloat(props.cornerRadius ?? 8)
        let card = layout == .card
        headline.font = font(card ? 16 : 15, bold: true)
        body.font = font(card ? 14 : 13)
        for label in [advertiser, store, price] { label.font = font(12) }
        button.font = font(layout == .row ? 13 : 14, bold: true)
        badge.font = font(11, bold: true)
        badge.text = props.badgeText ?? "Ad"
        backgroundColor = color(props.backgroundColor)
        headline.textColor = color(props.headlineColor) ?? .label
        let bodyColor = color(props.bodyColor) ?? .secondaryLabel
        for label in [advertiser, body, store, price] {
            label.textColor = bodyColor
        }
        badge.outlined = badgeAtEnd
        badge.color =
            color(props.badgeColor)
            ?? (badgeAtEnd ? bodyColor : UIColor(red: 0.98, green: 0.74, blue: 0.02, alpha: 1))
        button.backgroundColor = color(props.buttonColor) ?? tintColor
        button.textColor = color(props.buttonTextColor) ?? .white
        button.layer.cornerRadius = radius
        media.layer.cornerRadius = radius
        icon.layer.cornerRadius = min(radius, 12)
    }

    /// The font the props name, by its own name or its family's, else the system's.
    private func font(_ size: CGFloat, bold: Bool = false) -> UIFont {
        let system = UIFont.systemFont(ofSize: size, weight: bold ? .semibold : .regular)
        func named(_ name: String) -> UIFont? {
            UIFont(name: name, size: size)
                ?? UIFont.fontNames(forFamilyName: name).first.flatMap {
                    UIFont(name: $0, size: size)
                }
        }
        if bold, let headline = props.headlineFontFamily { return named(headline) ?? system }
        guard let family = props.fontFamily, let font = named(family) else { return system }
        let heavy = bold ? font.fontDescriptor.withSymbolicTraits(.traitBold) : nil
        return heavy.map { UIFont(descriptor: $0, size: size) } ?? font
    }

    override func tintColorDidChange() {
        super.tintColorDidChange()
        style()
    }

    // MARK: Layout

    /// Google serves no native ad in a view smaller than this, in points.
    private static let smallestSide: CGFloat = 32
    /// Google asks for a video of at least this size on each side, in points.
    private static let smallestVideoSide: CGFloat = 120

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
        let content = ad.mediaContent
        icon.isHidden = icon.image == nil
        body.isHidden = isEmpty(body)
        advertiser.isHidden = layout == .row || videoBeside(content) || isEmpty(advertiser)
        button.isHidden = isEmpty(button)
        store.isHidden = layout != .medium || isEmpty(store)
        price.isHidden = layout != .medium || isEmpty(price)
        // Google requires the video of an ad to show, but only recommends its picture.
        media.isHidden =
            !(content.hasVideoContent || (layout != .small && content.aspectRatio > 0))
        headline.numberOfLines = layout == .card ? 1 : 2
        let inner = width - 2 * Self.padding
        if videoBeside(content) { return arrangeBesideVideo(inner) }
        return switch layout {
        case .small: arrangeSmall(inner)
        case .medium: arrangeMedium(content, inner)
        case .row: arrangeRow(inner)
        case .card: arrangeCard(inner)
        }
    }

    private func isEmpty(_ label: UILabel) -> Bool { label.text?.isEmpty ?? true }

    /// One row: icon, then the headline over one line of text with the badge at its end, then the
    /// picture and the button.
    private func arrangeRow(_ inner: CGFloat) -> CGFloat {
        let side: CGFloat = 48
        var left = Self.padding
        var right = Self.padding + inner
        let buttonWidth =
            button.isHidden ? 0 : min(max(button.intrinsicContentSize.width + 20, 64), inner * 0.3)
        let badgeSize = badge.size
        if !icon.isHidden { left += side + Self.gap }
        if !button.isHidden { right -= buttonWidth + Self.gap }
        if !media.isHidden { right -= side + Self.gap }
        let width = max(right - left, 0)
        let fit = CGSize(width: width, height: .infinity)
        let texts = headline.sizeThatFits(fit).height + 2 + badgeSize.height
        let height = max(side, texts)
        let middle = Self.padding + height / 2
        icon.frame = CGRect(x: Self.padding, y: middle - side / 2, width: side, height: side)
        media.frame = CGRect(
            x: right + Self.gap, y: middle - side / 2, width: side, height: side)
        button.frame = CGRect(
            x: Self.padding + inner - buttonWidth, y: middle - 16, width: buttonWidth, height: 32)
        let y = line(headline, y: middle - texts / 2, x: left, width: width, gap: 0) + 2
        badge.frame = CGRect(
            origin: CGPoint(x: left + width - badgeSize.width, y: y), size: badgeSize)
        body.numberOfLines = 1
        let bodyHeight = body.intrinsicContentSize.height
        body.frame = CGRect(
            x: left, y: y + (badgeSize.height - bodyHeight) / 2,
            width: max(width - badgeSize.width - Self.gap, 0), height: bodyHeight)
        return (height + 2 * Self.padding).rounded(.up)
    }

    /// The video, and beside it the icon, headline, one line of text and badge over the button.
    private func arrangeBesideVideo(_ inner: CGFloat) -> CGFloat {
        let side = Self.smallestVideoSide
        let top = Self.padding
        media.frame = CGRect(x: Self.padding, y: top, width: side, height: side)
        let x = media.frame.maxX + Self.gap
        let width = max(inner - side - Self.gap, 0)
        body.numberOfLines = 1
        _ = names(second: body, iconSide: 40, x: x, width)
        button.frame = CGRect(x: x, y: top + side - 36, width: width, height: 36)
        return top + side + Self.padding
    }

    /// Icon, headline, advertiser and badge, then text, the media, and a wide button.
    private func arrangeCard(_ inner: CGFloat) -> CGFloat {
        let x = Self.padding
        var y = names(second: advertiser, iconSide: 44, x: x, inner)
        body.numberOfLines = 2
        y = line(body, y: y, x: x, width: inner, gap: Self.gap)
        if !media.isHidden {
            media.frame = CGRect(x: x, y: y + Self.gap, width: inner, height: 180)
            y = media.frame.maxY
        }
        if !button.isHidden {
            button.frame = CGRect(x: x, y: y + Self.gap, width: inner, height: 40)
            y = button.frame.maxY
        }
        return (y + Self.padding).rounded(.up)
    }

    /// The icon, two lines beside it, and the badge at the end, all on one middle line; returns
    /// the bottom.
    private func names(second: UILabel, iconSide: CGFloat, x: CGFloat, _ inner: CGFloat)
        -> CGFloat
    {
        let top = Self.padding
        let side = icon.isHidden ? 0 : iconSide
        let textX = x + (side > 0 ? side + Self.gap : 0)
        let badgeSize = badge.size
        let textWidth = max(x + inner - badgeSize.width - Self.gap - textX, 0)
        let fit = CGSize(width: textWidth, height: .infinity)
        let first = headline.sizeThatFits(fit).height
        let texts = first + (second.isHidden ? 0 : 2 + second.sizeThatFits(fit).height)
        let height = max(texts, side, badgeSize.height)
        icon.frame = CGRect(x: x, y: top + (height - side) / 2, width: side, height: side)
        let textY = top + (height - texts) / 2
        headline.frame = CGRect(x: textX, y: textY, width: textWidth, height: first)
        _ = line(second, y: textY + first, x: textX, width: textWidth, gap: 2)
        badge.frame = CGRect(
            origin: CGPoint(
                x: x + inner - badgeSize.width, y: top + (height - badgeSize.height) / 2),
            size: badgeSize)
        return top + height
    }

    /// One row: icon, then the badge, headline and text, then the button.
    private func arrangeSmall(_ inner: CGFloat) -> CGFloat {
        let x = Self.padding
        let top = Self.padding
        let iconSide: CGFloat = icon.isHidden ? 0 : 56
        icon.frame = CGRect(x: x, y: top, width: iconSide, height: iconSide)
        let buttonWidth =
            button.isHidden
            ? 0 : min(max(button.intrinsicContentSize.width + 24, 72), inner * 0.35)
        let textX = x + (iconSide > 0 ? iconSide + Self.gap : 0)
        let buttonSpace = buttonWidth > 0 ? buttonWidth + Self.gap : 0
        let textWidth = max(inner - (textX - x) - buttonSpace, 0)
        body.numberOfLines = 1
        var y = top
        y = line(badgeRow: y, x: textX, width: textWidth)
        y = line(body, y: y, x: textX, width: textWidth, gap: 2)
        y = line(advertiser, y: y, x: textX, width: textWidth, gap: 2)
        let rowHeight = max(y - top, iconSide)
        button.frame = CGRect(
            x: x + inner - buttonWidth, y: top + (rowHeight - 36) / 2, width: buttonWidth,
            height: 36)
        return (top + max(rowHeight, 36) + Self.padding).rounded(.up)
    }

    /// The media on top, then icon and headline, text, and store, price and button.
    private func arrangeMedium(_ content: MediaContent, _ inner: CGFloat) -> CGFloat {
        let x = Self.padding
        var y = Self.padding
        if !media.isHidden {
            let ratio = content.aspectRatio > 0 ? content.aspectRatio : 16 / 9
            let height = min(max(inner / ratio, Self.smallestVideoSide), inner)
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
        badge.frame = CGRect(origin: CGPoint(x: x, y: y + 2), size: badge.size)
        let taken = badge.size.width + 6
        let size = headline.sizeThatFits(CGSize(width: max(width - taken, 0), height: .infinity))
        headline.frame = CGRect(
            x: x + taken, y: y, width: max(width - taken, 0), height: size.height)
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
                mediaAspectRatio: content.aspectRatio > 0 ? Double(content.aspectRatio) : nil,
                height: Double(height)))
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
        advertiser.text = nativeAd.advertiser
        body.text = nativeAd.body
        store.text = nativeAd.store
        price.text = nativeAd.price
        button.text = nativeAd.callToAction
        icon.image = nativeAd.icon?.image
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
        // Google counts a hidden part as one that lies on top of the others.
        func shown<Part: UIView>(_ part: Part) -> Part? { part.isHidden ? nil : part }
        arrange(width: bounds.width)
        adView.headlineView = headline
        adView.advertiserView = shown(advertiser)
        adView.bodyView = shown(body)
        adView.iconView = shown(icon)
        adView.storeView = shown(store)
        adView.priceView = shown(price)
        adView.callToActionView = shown(button)
        adView.mediaView = shown(media)
        adView.nativeAd = nativeAd
        // Google's view applies this only to the picture it already has.
        media.contentMode = badgeAtEnd ? .scaleAspectFill : .scaleAspectFit
    }

    func adLoader(_ adLoader: AdLoader, didFailToReceiveAdWithError error: any Error) {
        guard adLoader === loader else { return }
        loader = nil
        events.failed(Ads.failure(adLoader.adUnitID, error))
    }

    func nativeAdDidRecordImpression(_ nativeAd: GoogleMobileAds.NativeAd) {
        events.impressionRecorded(AdUnit(unitId: props.unitId ?? ""))
    }

    func nativeAdDidRecordClick(_ nativeAd: GoogleMobileAds.NativeAd) {
        events.clicked(AdUnit(unitId: props.unitId ?? ""))
    }

    func nativeAd(_ nativeAd: GoogleMobileAds.NativeAd, didRecordPaidEventWith value: AdValue) {
        events.paid(Ads.revenue(props.unitId ?? "", value))
    }
}

/// The word that marks an ad: white on a color, or an outline in it. It draws itself, so its
/// colors follow light and dark.
private final class Badge: UILabel {
    var outlined = false { didSet { recolor() } }
    var color = UIColor.label { didSet { recolor() } }

    private func recolor() {
        textColor = outlined ? color : .white
        setNeedsDisplay()
    }

    var size: CGSize {
        let text = intrinsicContentSize
        return CGSize(width: max(text.width + (outlined ? 12 : 8), 22), height: outlined ? 20 : 16)
    }

    override func draw(_ rect: CGRect) {
        if outlined {
            let line = UIBezierPath(
                roundedRect: bounds.insetBy(dx: 0.5, dy: 0.5), cornerRadius: 6)
            color.setStroke()
            line.stroke()
        } else {
            color.setFill()
            UIBezierPath(roundedRect: bounds, cornerRadius: 3).fill()
        }
        super.draw(rect)
    }
}
