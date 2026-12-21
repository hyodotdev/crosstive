import CrosstiveRuntime
import GoogleMobileAds
import UIKit
import UserMessagingPlatform

/// A view that loads its ad once `start` has finished.
@MainActor
protocol StartObserver: AnyObject {
    func adsStarted()
}

/// The SDK's state for the whole app: the app id, `start`, the settings,
/// consent, and the full-screen ads `load` holds.
@MainActor
final class Ads {
    nonisolated static let shared = Ads()

    nonisolated let paidEvents = Broadcast<AdRevenue>()
    nonisolated let clickedEvents = Broadcast<AdUnit>()
    /// The start in progress or finished; `start` runs the SDK's once.
    private var starting: Task<Void, Never>?
    private(set) var isStarted = false
    private let startObservers = NSHashTable<AnyObject>.weakObjects()
    /// Whether a full-screen ad, a consent form, or the inspector shows.
    private var presenting = false
    private var slots: [String: FullScreenSlot] = [:]
    /// Numbers every `load` in call order, across JavaScript reloads.
    private var loadCount = 0
    /// Loads numbered up to this one belong to a JavaScript that stopped.
    private var droppedLoads = 0

    nonisolated private init() {}

    /// The AdMob app id the app sets in `Info.plist`, or `nil`. Google's SDK
    /// stops the app when it starts without one, so nothing touches it before.
    static var appID: String? {
        guard
            let id = Bundle.main.object(forInfoDictionaryKey: "GADApplicationIdentifier")
                as? String,
            id.hasPrefix("ca-app-pub-"), id.contains("~")
        else { return nil }
        return id
    }

    private func requireAppID() throws(AdsError) {
        if Self.appID == nil { throw .notConfigured }
    }

    // MARK: Start and settings

    func start() async throws(AdsError) {
        try requireAppID()
        if let starting {
            await starting.value
            return
        }
        let task = Task { @MainActor in
            await withCheckedContinuation { continuation in
                MobileAds.shared.start { _ in continuation.resume() }
            }
            self.isStarted = true
            for case let observer as StartObserver in self.startObservers.allObjects {
                observer.adsStarted()
            }
            self.startObservers.removeAllObjects()
        }
        starting = task
        await task.value
    }

    /// Calls `adsStarted` on `observer` once `start` finishes, unless it has.
    func whenStarted(_ observer: StartObserver) {
        if isStarted {
            observer.adsStarted()
        } else {
            startObservers.add(observer)
        }
    }

    /// Replaces the settings of every request with `settings`.
    func configure(_ settings: AdSettings) throws(AdsError) {
        try requireAppID()
        let volume = settings.volume ?? 1
        guard (0...1).contains(volume) else {
            throw .failed(message: "volume must be from 0 to 1, not \(volume).")
        }
        let ads = MobileAds.shared
        let configuration = ads.requestConfiguration
        configuration.testDeviceIdentifiers = settings.testDeviceIds
        configuration.maxAdContentRating = settings.maxContentRating.map(Self.rating)
        // Google's single setting replaces the child-directed and under-age tags.
        let child = settings.childDirected == true || settings.underAgeOfConsent == true
        configuration.ageRestrictedTreatment = child ? .child : .unspecified
        ads.applicationVolume = Float(volume)
        ads.isApplicationMuted = settings.muted ?? false
    }

    private static func rating(_ rating: AdContentRating) -> GADMaxAdContentRating {
        switch rating {
        case .general: .general
        case .parentalGuidance: .parentalGuidance
        case .teen: .teen
        case .matureAudience: .matureAudience
        }
    }

    // MARK: Consent

    func updateConsent(_ options: ConsentOptions) async throws(AdsError) -> ConsentState {
        try requireAppID()
        let parameters = RequestParameters()
        parameters.isTaggedForUnderAgeOfConsent = options.underAgeOfConsent ?? false
        if options.debugGeography != nil || options.testDeviceIds != nil {
            let debug = DebugSettings()
            debug.testDeviceIdentifiers = options.testDeviceIds
            debug.geography = Self.geography(options.debugGeography)
            parameters.debugSettings = debug
        }
        let failure = await withCheckedContinuation { continuation in
            ConsentInformation.shared.requestConsentInfoUpdate(with: parameters) {
                continuation.resume(returning: $0?.localizedDescription)
            }
        }
        if let failure { throw .failed(message: failure) }
        return consent()
    }

    private static func geography(
        _ geography: DebugGeography?
    ) -> UserMessagingPlatform.DebugGeography {
        switch geography {
        case .eea: .EEA
        case .regulatedUsState: .regulatedUSState
        case .other: .other
        case nil: .disabled
        }
    }

    func showConsentForm() async throws(AdsError) -> ConsentState {
        try requireAppID()
        try await presentForm { presenter, done in
            ConsentForm.loadAndPresentIfRequired(from: presenter) { done($0) }
        }
        return consent()
    }

    func showPrivacyOptions() async throws(AdsError) -> ConsentState {
        try requireAppID()
        try await presentForm { presenter, done in
            ConsentForm.presentPrivacyOptionsForm(from: presenter) { done($0) }
        }
        return consent()
    }

    /// Shows a form of Google's over the app and waits until it closes.
    private func presentForm(
        _ present: (UIViewController, @escaping @Sendable ((any Error)?) -> Void) -> Void
    ) async throws(AdsError) {
        let presenter = try beginPresenting()
        defer { presenting = false }
        let failure = await withCheckedContinuation { continuation in
            present(presenter) { continuation.resume(returning: $0?.localizedDescription) }
        }
        if let failure { throw .failed(message: failure) }
    }

    func consent() -> ConsentState {
        guard Self.appID != nil else {
            return ConsentState(
                status: .unknown, canRequestAds: false, privacyOptionsRequired: false,
                formAvailable: false)
        }
        let info = ConsentInformation.shared
        let status: ConsentStatus =
            switch info.consentStatus {
            case .required: .required
            case .notRequired: .notRequired
            case .obtained: .obtained
            default: .unknown
            }
        return ConsentState(
            status: status,
            canRequestAds: info.canRequestAds,
            privacyOptionsRequired: info.privacyOptionsRequirementStatus == .required,
            formAvailable: info.formStatus == .available)
    }

    func resetConsent() {
        guard Self.appID != nil else { return }
        ConsentInformation.shared.reset()
    }

    // MARK: Full-screen ads

    func load(_ format: FullScreenFormat, unitId: String, request: AdRequest) async throws(AdsError)
    {
        loadCount += 1
        let order = loadCount
        try await start()
        let ad: FullScreenSlot.Ad
        do {
            ad = try await FullScreenSlot.load(
                format, unitId: unitId, request: self.request(request))
        } catch {
            throw Self.loadFailure(error)
        }
        // The newest ad that loaded wins, so a newer load that fails keeps this one.
        guard order > droppedLoads, order > slots[unitId]?.order ?? 0 else { return }
        slots[unitId] = FullScreenSlot(unitId: unitId, order: order, ad: ad, request: request)
    }

    func loaded(_ unitId: String) -> Bool {
        guard let slot = slots[unitId] else { return false }
        if slot.expired { slots[unitId] = nil }
        return !slot.expired
    }

    func show(_ unitId: String) async throws(AdsError) -> AdReward? {
        guard let slot = slots[unitId], !slot.expired else {
            slots[unitId] = nil
            throw .notLoaded
        }
        let presenter = try beginPresenting()
        defer { presenting = false }
        // An ad shows once, so `load` can hold the next while this one shows.
        slots[unitId] = nil
        return try await slot.present(from: presenter)
    }

    /// Forgets the ads `load` holds, for the next JavaScript.
    func dropFullScreenAds() {
        slots.removeAll()
        droppedLoads = loadCount
    }

    func openAdInspector() async throws(AdsError) {
        try await start()
        let presenter = try beginPresenting()
        defer { presenting = false }
        let failure = await withCheckedContinuation { continuation in
            MobileAds.shared.presentAdInspector(from: presenter) {
                continuation.resume(returning: $0?.localizedDescription)
            }
        }
        if let failure { throw .failed(message: failure) }
    }

    /// Where a full-screen ad or form goes; `busy` while one shows or the
    /// app is not in front. The caller sets `presenting` back to `false`.
    private func beginPresenting() throws(AdsError) -> UIViewController {
        guard !presenting, UIApplication.shared.applicationState == .active,
            let presenter = Self.presenter()
        else { throw .busy }
        presenting = true
        return presenter
    }

    // MARK: Shared helpers

    /// The view controller on top of the app's active window.
    static func presenter() -> UIViewController? {
        let window = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }?.keyWindow
        var top = window?.rootViewController
        while let presented = top?.presentedViewController, !presented.isBeingDismissed {
            top = presented
        }
        return top
    }

    /// Google's request for `request`.
    func request(_ request: AdRequest?) -> Request {
        let made = Request()
        made.keywords = request?.keywords
        made.contentURL = request?.contentUrl
        if request?.nonPersonalized == true {
            let extras = Extras()
            extras.additionalParameters = ["npa": "1"]
            made.register(extras)
        }
        return made
    }

    static func loadFailure(_ error: any Error) -> AdsError {
        let error = error as NSError
        return .loadFailed(
            errorCode: Int32(clamping: error.code), message: error.localizedDescription)
    }

    static func failure(_ unitId: String, _ error: any Error) -> AdFailure {
        let error = error as NSError
        return AdFailure(
            unitId: unitId, errorCode: Int32(clamping: error.code),
            message: error.localizedDescription)
    }

    static func revenue(_ unitId: String, _ value: AdValue) -> AdRevenue {
        let precision: AdRevenuePrecision =
            switch value.precision {
            case .estimated: .estimated
            case .publisherProvided: .publisherProvided
            case .precise: .precise
            default: .unknown
            }
        return AdRevenue(
            unitId: unitId, value: value.value.doubleValue, currency: value.currencyCode,
            precision: precision)
    }
}

/// Hands each value to every open stream.
final class Broadcast<Value: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var continuations: [UUID: AsyncStream<Value>.Continuation] = [:]

    func stream() -> AsyncStream<Value> {
        AsyncStream { continuation in
            let id = UUID()
            lock.withLock { continuations[id] = continuation }
            continuation.onTermination = { [weak self] _ in
                self?.lock.withLock { _ = self?.continuations.removeValue(forKey: id) }
            }
        }
    }

    func yield(_ value: Value) {
        for continuation in lock.withLock({ Array(continuations.values) }) {
            continuation.yield(value)
        }
    }
}

/// `#RRGGBB` or `#RRGGBBAA` as a color, or `nil` for anything else.
func color(_ text: String?) -> UIColor? {
    guard let text, text.first == "#" else { return nil }
    let digits = text.dropFirst()
    guard digits.count == 6 || digits.count == 8, digits.allSatisfy(\.isHexDigit),
        let value = UInt32(digits, radix: 16)
    else { return nil }
    let rgba = digits.count == 6 ? value << 8 | 0xFF : value
    return UIColor(
        red: CGFloat(rgba >> 24 & 0xFF) / 255, green: CGFloat(rgba >> 16 & 0xFF) / 255,
        blue: CGFloat(rgba >> 8 & 0xFF) / 255, alpha: CGFloat(rgba & 0xFF) / 255)
}
