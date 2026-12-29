package io.github.hyodotdev.crosstive.googlemobileads

import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch

/** The Kotlin implementation of the GoogleMobileAds module, on Google's Next-Gen SDK. */
class GoogleMobileAdsModule : GoogleMobileAdsSpec {
    override suspend fun start() = Ads.start()

    override suspend fun configure(settings: AdSettings) = Ads.configure(settings)

    override suspend fun updateConsent(options: ConsentOptions) = Ads.updateConsent(options)

    override suspend fun showConsentForm() = Ads.showConsentForm()

    override suspend fun showPrivacyOptions() = Ads.showPrivacyOptions()

    override suspend fun consent() = Ads.consent()

    override suspend fun resetConsent() = Ads.resetConsent()

    override suspend fun load(format: FullScreenFormat, unitId: String, options: AdRequest) =
        Ads.load(format, unitId, options)

    override suspend fun isLoaded(unitId: String) = Ads.isLoaded(unitId)

    override suspend fun show(unitId: String) = Ads.show(unitId)

    override suspend fun openAdInspector() = Ads.openAdInspector()

    override fun paid(): Flow<AdRevenue> = Ads.paid

    override fun clicked(): Flow<AdUnit> = Ads.clicked

    override fun javaScriptStopped() {
        Crosstive.scope.launch(Dispatchers.Main) { Ads.dropFullScreenAds() }
    }
}
