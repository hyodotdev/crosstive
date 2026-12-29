import CrosstiveRuntime
import GoogleMobileAds
import UIKit

/// One full-screen ad that `load` holds for a unit until `show`.
@MainActor
final class FullScreenSlot: NSObject, FullScreenContentDelegate {
    enum Ad {
        case interstitial(InterstitialAd)
        case rewarded(RewardedAd)
        case rewardedInterstitial(RewardedInterstitialAd)
        case appOpen(AppOpenAd)
    }

    let unitId: String
    /// The number `Ads.load` gave the load of this ad.
    let order: Int
    private let ad: Ad
    private let loadedAt = Date()
    /// What the user earned while the ad showed.
    private var earned: AdReward?
    private var finish: CheckedContinuation<Result<AdReward?, GoogleMobileAdsError>, Never>?

    init(unitId: String, order: Int, ad: Ad, request: AdRequest) {
        self.unitId = unitId
        self.order = order
        self.ad = ad
        super.init()
        let options = ServerSideVerificationOptions()
        options.userIdentifier = request.rewardUserId
        options.customRewardText = request.rewardCustomData
        let verifies = request.rewardUserId != nil || request.rewardCustomData != nil
        switch ad {
        case .interstitial(let ad):
            ad.fullScreenContentDelegate = self
        case .rewarded(let ad):
            ad.fullScreenContentDelegate = self
            if verifies { ad.serverSideVerificationOptions = options }
        case .rewardedInterstitial(let ad):
            ad.fullScreenContentDelegate = self
            if verifies { ad.serverSideVerificationOptions = options }
        case .appOpen(let ad):
            ad.fullScreenContentDelegate = self
        }
    }

    static func load(
        _ format: FullScreenFormat, unitId: String, request: Request
    ) async throws -> Ad {
        switch format {
        case .interstitial:
            .interstitial(try await InterstitialAd.load(with: unitId, request: request))
        case .rewarded:
            .rewarded(try await RewardedAd.load(with: unitId, request: request))
        case .rewardedInterstitial:
            .rewardedInterstitial(
                try await RewardedInterstitialAd.load(with: unitId, request: request))
        case .appOpen:
            .appOpen(try await AppOpenAd.load(with: unitId, request: request))
        }
    }

    /// Google shows an app open ad up to four hours after it loads, others one.
    var expired: Bool {
        let lifetime: TimeInterval =
            if case .appOpen = ad { 4 * 3600 } else { 3600 }
        return Date().timeIntervalSince(loadedAt) >= lifetime
    }

    /// Shows the ad and waits until the user closes it.
    func present(from presenter: UIViewController) async throws(GoogleMobileAdsError) -> AdReward? {
        do {
            switch ad {
            case .interstitial(let ad): try ad.canPresent(from: presenter)
            case .rewarded(let ad): try ad.canPresent(from: presenter)
            case .rewardedInterstitial(let ad): try ad.canPresent(from: presenter)
            case .appOpen(let ad): try ad.canPresent(from: presenter)
            }
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        let result = await withCheckedContinuation { continuation in
            finish = continuation
            switch ad {
            case .interstitial(let ad):
                ad.present(from: presenter)
            case .rewarded(let ad):
                // The ad keeps its handler, so the handler holds the ad weakly.
                ad.present(from: presenter) { [weak self, weak ad] in
                    if let ad { self?.earn(ad.adReward) }
                }
            case .rewardedInterstitial(let ad):
                ad.present(from: presenter) { [weak self, weak ad] in
                    if let ad { self?.earn(ad.adReward) }
                }
            case .appOpen(let ad):
                ad.present(from: presenter)
            }
        }
        return try result.get()
    }

    private func earn(_ reward: GoogleMobileAds.AdReward) {
        earned = AdReward(kind: reward.type, amount: reward.amount.doubleValue)
    }

    private func end(_ result: Result<AdReward?, GoogleMobileAdsError>) {
        finish?.resume(returning: result)
        finish = nil
    }

    func adDidDismissFullScreenContent(_ ad: any FullScreenPresentingAd) {
        end(.success(earned))
    }

    func ad(
        _ ad: any FullScreenPresentingAd,
        didFailToPresentFullScreenContentWithError error: any Error
    ) {
        end(.failure(.failed(message: error.localizedDescription)))
    }

    func adDidRecordClick(_ ad: any FullScreenPresentingAd) {
        Ads.shared.clickedEvents.send(AdUnit(unitId: unitId))
    }

    func ad(_ ad: any FullScreenPresentingAd, didRecordPaidEventWith value: AdValue) {
        Ads.shared.paidEvents.send(Ads.revenue(unitId, value))
    }
}
