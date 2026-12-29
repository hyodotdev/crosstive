package io.github.hyodotdev.crosstive.googlemobileads

import android.app.Activity
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import com.google.android.libraries.ads.mobile.sdk.MobileAds
import com.google.android.libraries.ads.mobile.sdk.common.AdValue
import com.google.android.libraries.ads.mobile.sdk.common.AgeRestrictedTreatment
import com.google.android.libraries.ads.mobile.sdk.common.LoadAdError
import com.google.android.libraries.ads.mobile.sdk.common.PrecisionType
import com.google.android.libraries.ads.mobile.sdk.common.RequestConfiguration
import com.google.android.libraries.ads.mobile.sdk.common.RequestConfiguration.MaxAdContentRating
import com.google.android.libraries.ads.mobile.sdk.initialization.InitializationConfig
import com.google.android.ump.ConsentDebugSettings
import com.google.android.ump.ConsentInformation
import com.google.android.ump.ConsentRequestParameters
import com.google.android.ump.FormError
import com.google.android.ump.UserMessagingPlatform
import io.github.hyodotdev.crosstive.Crosstive
import java.util.Collections
import java.util.WeakHashMap
import kotlin.coroutines.resume
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** A view that loads its ad once `start` has finished. */
internal interface StartObserver {
    fun adsStarted()
}

/**
 * The SDK's state for the whole app: the app id, `start`, the settings, consent, and the
 * full-screen ads `load` holds. Its state changes on the main thread only.
 */
internal object Ads {
    private const val APP_ID_KEY = "com.google.android.gms.ads.APPLICATION_ID"

    val paid = MutableSharedFlow<AdRevenue>(extraBufferCapacity = 16)
    val clicked = MutableSharedFlow<AdUnit>(extraBufferCapacity = 16)
    val main = Handler(Looper.getMainLooper())

    /** The start in progress or finished, with its failure or `null`. */
    private var starting: CompletableDeferred<String?>? = null
    var isStarted = false
        private set
    private val startObservers = Collections.newSetFromMap(WeakHashMap<StartObserver, Boolean>())
    private var settings: AdSettings? = null

    /** Whether a full-screen ad, a consent form, or the inspector shows. */
    private var presenting = false
    private val slots = HashMap<String, FullScreenSlot>()

    /** Numbers every `load` in call order, across JavaScript reloads. Used on the main thread. */
    private var loadCount = 0

    /** Loads numbered up to this one belong to a JavaScript that stopped. */
    private var droppedLoads = 0

    /** The AdMob app id the app sets in its manifest, or `null`. Nothing touches the SDK without it. */
    val appId: String? by lazy {
        val context = Crosstive.applicationContext
        val info = context.packageManager
            .getApplicationInfo(context.packageName, PackageManager.GET_META_DATA)
        info.metaData?.getString(APP_ID_KEY)?.takeIf { it.startsWith("ca-app-pub-") && '~' in it }
    }

    private fun requireAppId(): String = appId ?: throw GoogleMobileAdsError.NotConfigured()

    // Start and settings

    suspend fun start() {
        val failure = withContext(Dispatchers.Main) {
            val id = requireAppId()
            starting ?: CompletableDeferred<String?>().also { started ->
                starting = started
                val configuration = InitializationConfig.Builder(id)
                    .setRequestConfiguration(requestConfiguration(settings))
                    .build()
                Crosstive.scope.launch(Dispatchers.Main) {
                    val error = withContext(Dispatchers.IO) {
                        // Google's initialize reads the disk and the network, so it runs off the main thread.
                        runCatching { MobileAds.initialize(Crosstive.applicationContext, configuration) }
                            .exceptionOrNull()
                    }
                    if (error != null) {
                        starting = null
                        started.complete(error.message ?: error.toString())
                        return@launch
                    }
                    isStarted = true
                    applySettings(settings)
                    val observers = startObservers.toList()
                    startObservers.clear()
                    for (observer in observers) observer.adsStarted()
                    started.complete(null)
                }
            }
        }.await()
        if (failure != null) throw GoogleMobileAdsError.Failed(failure)
    }

    /** Calls `adsStarted` on [observer] once `start` finishes, unless it has. */
    fun whenStarted(observer: StartObserver) {
        if (isStarted) observer.adsStarted() else startObservers.add(observer)
    }

    /** Replaces the settings of every request with [settings]. */
    suspend fun configure(settings: AdSettings) = withContext(Dispatchers.Main) {
        requireAppId()
        val volume = settings.volume ?: 1.0
        if (volume !in
            0.0..1.0
        ) {
            throw GoogleMobileAdsError.InvalidInput("`volume` must be from 0 to 1, not $volume.")
        }
        this@Ads.settings = settings
        // Google's SDK takes settings only once it started; `start` applies them then.
        if (isStarted) applySettings(settings)
    }

    private fun applySettings(settings: AdSettings?) {
        MobileAds.setRequestConfiguration(requestConfiguration(settings))
        MobileAds.setUserControlledAppVolume((settings?.volume ?: 1.0).toFloat())
        MobileAds.setUserMutedApp(settings?.muted ?: false)
    }

    private fun requestConfiguration(settings: AdSettings?): RequestConfiguration {
        // Google's single setting replaces the child-directed and under-age tags.
        val child = settings?.childDirected == true || settings?.underAgeOfConsent == true
        return RequestConfiguration.Builder()
            .setTestDeviceIds(settings?.testDeviceIds.orEmpty())
            .setMaxAdContentRating(
                when (settings?.maxContentRating) {
                    AdContentRating.GENERAL -> MaxAdContentRating.MAX_AD_CONTENT_RATING_G
                    AdContentRating.PARENTAL_GUIDANCE -> MaxAdContentRating.MAX_AD_CONTENT_RATING_PG
                    AdContentRating.TEEN -> MaxAdContentRating.MAX_AD_CONTENT_RATING_T
                    AdContentRating.MATURE_AUDIENCE -> MaxAdContentRating.MAX_AD_CONTENT_RATING_MA
                    null -> MaxAdContentRating.MAX_AD_CONTENT_RATING_UNSPECIFIED
                }
            )
            .setAgeRestrictedTreatment(
                if (child) AgeRestrictedTreatment.CHILD else AgeRestrictedTreatment.UNSPECIFIED
            )
            .build()
    }

    // Consent

    suspend fun updateConsent(options: ConsentOptions): ConsentState = withContext(Dispatchers.Main) {
        val id = requireAppId()
        val activity = Crosstive.currentActivity ?: throw GoogleMobileAdsError.Busy()
        val parameters = ConsentRequestParameters.Builder()
            .setAdMobAppId(id)
            .setTagForUnderAgeOfConsent(options.underAgeOfConsent ?: false)
        if (options.debugGeography != null || options.testDeviceIds != null) {
            val debug = ConsentDebugSettings.Builder(activity).setDebugGeography(
                when (options.debugGeography) {
                    DebugGeography.EEA -> ConsentDebugSettings.DebugGeography.DEBUG_GEOGRAPHY_EEA

                    DebugGeography.REGULATED_US_STATE ->
                        ConsentDebugSettings.DebugGeography.DEBUG_GEOGRAPHY_REGULATED_US_STATE

                    DebugGeography.OTHER -> ConsentDebugSettings.DebugGeography.DEBUG_GEOGRAPHY_OTHER

                    null -> ConsentDebugSettings.DebugGeography.DEBUG_GEOGRAPHY_DISABLED
                }
            )
            for (device in options.testDeviceIds.orEmpty()) debug.addTestDeviceHashedId(device)
            parameters.setConsentDebugSettings(debug.build())
        }
        val failure = suspendCancellableCoroutine { continuation ->
            information().requestConsentInfoUpdate(
                activity,
                parameters.build(),
                { continuation.resume(null) },
                { error: FormError -> continuation.resume(error.message) }
            )
        }
        if (failure != null) throw GoogleMobileAdsError.Failed(failure)
        consentState()
    }

    suspend fun showConsentForm(): ConsentState = withContext(Dispatchers.Main) {
        requireAppId()
        presentForm { activity, done ->
            UserMessagingPlatform.loadAndShowConsentFormIfRequired(activity, done)
        }
        consentState()
    }

    suspend fun showPrivacyOptions(): ConsentState = withContext(Dispatchers.Main) {
        requireAppId()
        presentForm { activity, done -> UserMessagingPlatform.showPrivacyOptionsForm(activity, done) }
        consentState()
    }

    /** Shows a form of Google's over the app and waits until it closes. */
    private suspend fun presentForm(
        present: (Activity, com.google.android.ump.ConsentForm.OnConsentFormDismissedListener) -> Unit
    ) {
        val activity = beginPresenting()
        try {
            val failure = suspendCancellableCoroutine { continuation ->
                present(activity) { error -> continuation.resume(error?.message) }
            }
            if (failure != null) throw GoogleMobileAdsError.Failed(failure)
        } finally {
            presenting = false
        }
    }

    suspend fun consent(): ConsentState = withContext(Dispatchers.Main) { consentState() }

    private fun information(): ConsentInformation =
        UserMessagingPlatform.getConsentInformation(Crosstive.applicationContext)

    private fun consentState(): ConsentState {
        if (appId == null) {
            return ConsentState(
                ConsentStatus.UNKNOWN,
                canRequestAds = false,
                privacyOptionsRequired = false,
                formAvailable = false
            )
        }
        val information = information()
        return ConsentState(
            status = when (information.consentStatus) {
                ConsentInformation.ConsentStatus.REQUIRED -> ConsentStatus.REQUIRED
                ConsentInformation.ConsentStatus.NOT_REQUIRED -> ConsentStatus.NOT_REQUIRED
                ConsentInformation.ConsentStatus.OBTAINED -> ConsentStatus.OBTAINED
                else -> ConsentStatus.UNKNOWN
            },
            canRequestAds = information.canRequestAds(),
            privacyOptionsRequired = information.privacyOptionsRequirementStatus ==
                ConsentInformation.PrivacyOptionsRequirementStatus.REQUIRED,
            formAvailable = information.isConsentFormAvailable
        )
    }

    suspend fun resetConsent() = withContext(Dispatchers.Main) {
        if (appId != null) information().reset()
    }

    // Full-screen ads

    suspend fun load(format: FullScreenFormat, unitId: String, request: AdRequest) {
        val order = withContext(Dispatchers.Main) { ++loadCount }
        start()
        withContext(Dispatchers.Main) {
            val slot = FullScreenSlot.load(format, unitId, request, order)
            // The newest ad that loaded wins, so a newer load that fails keeps this one.
            if (order <= droppedLoads || order < (slots[unitId]?.order ?: 0)) {
                slot.destroy()
                return@withContext
            }
            slots.put(unitId, slot)?.destroy()
        }
    }

    suspend fun isLoaded(unitId: String): Boolean = withContext(Dispatchers.Main) {
        val slot = slots[unitId] ?: return@withContext false
        if (slot.expired) slots.remove(unitId)?.destroy()
        !slot.expired
    }

    suspend fun show(unitId: String): AdReward? = withContext(Dispatchers.Main) {
        val slot = slots[unitId]
        if (slot == null || slot.expired) {
            slots.remove(unitId)?.destroy()
            throw GoogleMobileAdsError.NotLoaded()
        }
        val activity = beginPresenting()
        // An ad shows once, so `load` can hold the next while this one shows.
        slots.remove(unitId)
        try {
            slot.show(activity)
        } finally {
            presenting = false
            slot.destroy()
        }
    }

    /** Forgets the ads `load` holds, for the next JavaScript. */
    fun dropFullScreenAds() {
        for (slot in slots.values) slot.destroy()
        slots.clear()
        droppedLoads = loadCount
    }

    suspend fun openAdInspector() {
        start()
        withContext(Dispatchers.Main) {
            beginPresenting()
            try {
                val failure = suspendCancellableCoroutine { continuation ->
                    MobileAds.openAdInspector { error -> main.post { continuation.resume(error?.message) } }
                }
                if (failure != null) throw GoogleMobileAdsError.Failed(failure)
            } finally {
                presenting = false
            }
        }
    }

    /** The activity a full-screen ad or form goes over; `busy` while one shows or none is in front. */
    private fun beginPresenting(): Activity {
        val activity = Crosstive.currentActivity
        if (presenting || activity == null || activity.isFinishing) throw GoogleMobileAdsError.Busy()
        presenting = true
        return activity
    }

    // Shared helpers

    /**
     * Runs [release] once the runtime takes [view] out of the container React mounts. React only
     * detaches a view it scrolls off, so its ad stays until then.
     */
    fun releaseOnRemoval(view: View, release: () -> Unit) {
        val container = view.parent as? ViewGroup ?: return
        container.setOnHierarchyChangeListener(object : ViewGroup.OnHierarchyChangeListener {
            override fun onChildViewAdded(parent: View, child: View) = Unit

            override fun onChildViewRemoved(parent: View, child: View) {
                if (child !== view) return
                container.setOnHierarchyChangeListener(null)
                release()
            }
        })
    }

    /** The extras that ask for ads that are not personalized, or `null`. */
    fun extras(request: AdRequest?): Bundle? =
        if (request?.nonPersonalized == true) Bundle().apply { putString("npa", "1") } else null

    fun loadFailure(error: LoadAdError) = GoogleMobileAdsError.LoadFailed(error.code.value, error.message)

    fun failure(unitId: String, error: LoadAdError) = AdFailure(unitId, error.code.value, error.message)

    fun revenue(unitId: String, value: AdValue) = AdRevenue(
        unitId = unitId,
        value = value.valueMicros / 1_000_000.0,
        currency = value.currencyCode,
        precision = when (value.precisionType) {
            PrecisionType.ESTIMATED -> AdRevenuePrecision.ESTIMATED
            PrecisionType.PUBLISHER_PROVIDED -> AdRevenuePrecision.PUBLISHER_PROVIDED
            PrecisionType.PRECISE -> AdRevenuePrecision.PRECISE
            else -> AdRevenuePrecision.UNKNOWN
        }
    )
}
