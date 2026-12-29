import CrosstiveRuntime

/// The Swift implementation of the GoogleMobileAds module, on Google's SDK.
final class GoogleMobileAdsModule: GoogleMobileAdsSpec {
    init() throws {}

    func start() async throws(GoogleMobileAdsError) {
        try await Ads.shared.start()
    }

    func configure(settings: AdSettings) async throws(GoogleMobileAdsError) {
        try await Ads.shared.configure(settings)
    }

    func updateConsent(options: ConsentOptions) async throws(GoogleMobileAdsError) -> ConsentState {
        try await Ads.shared.updateConsent(options)
    }

    func showConsentForm() async throws(GoogleMobileAdsError) -> ConsentState {
        try await Ads.shared.showConsentForm()
    }

    func showPrivacyOptions() async throws(GoogleMobileAdsError) -> ConsentState {
        try await Ads.shared.showPrivacyOptions()
    }

    func consent() async -> ConsentState {
        await Ads.shared.consent()
    }

    func resetConsent() async {
        await Ads.shared.resetConsent()
    }

    func load(format: FullScreenFormat, unitId: String, options: AdRequest)
        async throws(GoogleMobileAdsError)
    {
        try await Ads.shared.load(format, unitId: unitId, request: options)
    }

    func isLoaded(unitId: String) async -> Bool {
        await Ads.shared.isLoaded(unitId)
    }

    func show(unitId: String) async throws(GoogleMobileAdsError) -> AdReward? {
        try await Ads.shared.show(unitId)
    }

    func openAdInspector() async throws(GoogleMobileAdsError) {
        try await Ads.shared.openAdInspector()
    }

    func paid() -> AsyncStream<AdRevenue> {
        Ads.shared.paidEvents.stream()
    }

    func clicked() -> AsyncStream<AdUnit> {
        Ads.shared.clickedEvents.stream()
    }

    func javaScriptStopped() {
        Ads.shared.reloads.add()
        Task { @MainActor in Ads.shared.dropFullScreenAds() }
    }
}
