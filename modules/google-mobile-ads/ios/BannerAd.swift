import CrosstiveRuntime
import GoogleMobileAds
import UIKit

/// A banner on Google's `BannerView`, sized from the view's width.
final class BannerAd: UIView, BannerAdSpec, BannerViewDelegate, StartObserver {
    var events = BannerAdEvents()
    private var props = BannerAdProps(unitId: nil, size: nil, maxHeight: nil, request: nil)
    private var banner: BannerView?
    /// The width the shown banner was sized for.
    private var loadedWidth: CGFloat = 0
    private var resize: Task<Void, Never>?

    init() {
        super.init(frame: .zero)
        clipsToBounds = true
    }

    /// The view is made in code only.
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: BannerAdProps) {
        guard props != self.props else { return }
        self.props = props
        reload()
    }

    func reload() {
        resize?.cancel()
        destroy()
        guard props.unitId != nil, superview != nil else { return }
        Ads.shared.whenStarted(self)
    }

    func adsStarted() {
        load()
    }

    private var adaptive: Bool {
        props.size == nil || props.size == .anchoredAdaptive || props.size == .inlineAdaptive
    }

    private func load() {
        guard banner == nil, let unitId = props.unitId, superview != nil, Ads.shared.isStarted
        else { return }
        let width = bounds.width
        // An adaptive size needs the width React gives; `layoutSubviews` loads then.
        if adaptive && width < 1 { return }
        let view = BannerView(adSize: size(width))
        view.adUnitID = unitId
        view.rootViewController = Ads.presenter()
        view.delegate = self
        addSubview(view)
        banner = view
        loadedWidth = width
        place()
        view.load(Ads.shared.request(props.request))
    }

    private func size(_ width: CGFloat) -> GoogleMobileAds.AdSize {
        switch props.size ?? .anchoredAdaptive {
        case .anchoredAdaptive:
            largeAnchoredAdaptiveBanner(width: width)
        case .inlineAdaptive:
            if let maxHeight = props.maxHeight {
                inlineAdaptiveBanner(width: width, maxHeight: max(CGFloat(maxHeight), 32))
            } else {
                currentOrientationInlineAdaptiveBanner(width: width)
            }
        case .banner: AdSizeBanner
        case .largeBanner: AdSizeLargeBanner
        case .mediumRectangle: AdSizeMediumRectangle
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        place()
        guard props.unitId != nil, Ads.shared.isStarted else { return }
        if banner == nil {
            load()
        } else if adaptive && abs(bounds.width - loadedWidth) >= 1 {
            // A rotation or a resize gets an ad for the new width, once it settles.
            resize?.cancel()
            resize = Task { @MainActor [weak self] in
                try? await Task.sleep(nanoseconds: 300_000_000)
                guard !Task.isCancelled, let self else { return }
                self.reload()
            }
        }
    }

    /// Puts the banner at the top, in the middle.
    private func place() {
        guard let banner else { return }
        let size = cgSize(for: banner.adSize)
        banner.frame = CGRect(
            x: ((bounds.width - size.width) / 2).rounded(), y: 0, width: size.width,
            height: size.height)
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        guard window != nil else { return }
        banner?.rootViewController = Ads.presenter()
    }

    override func willMove(toSuperview newSuperview: UIView?) {
        super.willMove(toSuperview: newSuperview)
        if newSuperview == nil {
            resize?.cancel()
            destroy()
        }
    }

    override func didMoveToSuperview() {
        super.didMoveToSuperview()
        if superview != nil && banner == nil { reload() }
    }

    private func destroy() {
        banner?.delegate = nil
        banner?.removeFromSuperview()
        banner = nil
    }

    // MARK: BannerViewDelegate

    func bannerViewDidReceiveAd(_ bannerView: BannerView) {
        place()
        let size = cgSize(for: bannerView.adSize)
        events.loaded(AdSize(width: Double(size.width), height: Double(size.height)))
    }

    func bannerView(_ bannerView: BannerView, didFailToReceiveAdWithError error: any Error) {
        events.failed(Ads.failure(bannerView.adUnitID ?? "", error))
    }

    func bannerViewDidRecordImpression(_ bannerView: BannerView) {
        events.impressionRecorded(AdUnit(unitId: bannerView.adUnitID ?? ""))
    }

    func bannerViewDidRecordClick(_ bannerView: BannerView) {
        events.clicked(AdUnit(unitId: bannerView.adUnitID ?? ""))
    }

    func bannerView(_ bannerView: BannerView, didRecordPaidEventWith value: AdValue) {
        events.paid(Ads.revenue(bannerView.adUnitID ?? "", value))
    }
}
