package io.github.hyodotdev.crosstive.firebaseanalytics

import com.google.android.gms.tasks.Task
import com.google.firebase.FirebaseApp
import com.google.firebase.analytics.FirebaseAnalytics
import com.google.firebase.analytics.FirebaseAnalytics.ConsentStatus
import com.google.firebase.analytics.FirebaseAnalytics.ConsentType
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.Json
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.ceil
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * The Kotlin implementation of the FirebaseAnalytics module. Firebase starts Analytics with the
 * app's process, from the `android.values` the app sets.
 */
class FirebaseAnalyticsModule : FirebaseAnalyticsSpec {
    override suspend fun logEvent(name: String, params: Map<String, Json>?) {
        val analytics = analytics()
        analytics.logEvent(name, AnalyticsRules.event(name, params.orEmpty()))
    }

    override suspend fun logScreenView(screenName: String, screenClass: String?) {
        val analytics = analytics()
        val params = AnalyticsRules.screen(screenName, screenClass)
        analytics.logEvent(FirebaseAnalytics.Event.SCREEN_VIEW, params)
    }

    override suspend fun setUserId(id: String?) {
        val analytics = analytics()
        AnalyticsRules.userId(id)
        analytics.setUserId(id)
    }

    override suspend fun setUserProperties(properties: Map<String, String?>) {
        val analytics = analytics()
        AnalyticsRules.userProperties(properties)
        for ((name, value) in properties) analytics.setUserProperty(name, value)
    }

    override suspend fun setDefaultEventParams(params: Map<String, Json>) {
        val analytics = analytics()
        analytics.setDefaultEventParameters(AnalyticsRules.defaults(params))
    }

    override suspend fun setSessionTimeout(seconds: Double) {
        val analytics = analytics()
        AnalyticsRules.sessionTimeout(seconds)
        analytics.setSessionTimeoutDuration(ceil(seconds * MILLIS_PER_SECOND).toLong())
    }

    override suspend fun setCollectionEnabled(enabled: Boolean) {
        analytics().setAnalyticsCollectionEnabled(enabled)
    }

    override suspend fun setConsent(consent: AnalyticsConsent) {
        val analytics = analytics()
        val settings = mapOf(
            ConsentType.ANALYTICS_STORAGE to consent.analyticsStorage,
            ConsentType.AD_STORAGE to consent.adStorage,
            ConsentType.AD_USER_DATA to consent.adUserData,
            ConsentType.AD_PERSONALIZATION to consent.adPersonalization
        ).mapNotNull { (type, granted) ->
            granted?.let { type to if (it) ConsentStatus.GRANTED else ConsentStatus.DENIED }
        }.toMap()
        // A type left out keeps its state.
        if (settings.isNotEmpty()) analytics.setConsent(settings)
    }

    override suspend fun appInstanceId(): String? = analytics().appInstanceId.answer()

    override suspend fun sessionId(): Double? = analytics().sessionId.answer()?.toDouble()

    override suspend fun reset() {
        analytics().resetAnalyticsData()
    }

    private fun analytics(): FirebaseAnalytics {
        if (!configured()) throw FirebaseAnalyticsError.NotConfigured()
        return FirebaseAnalytics.getInstance(Crosstive.applicationContext)
    }

    /** Whether Firebase built its default app from the values the app sets. */
    private fun configured(): Boolean {
        val options = FirebaseApp.getApps(Crosstive.applicationContext)
            .firstOrNull { it.name == FirebaseApp.DEFAULT_APP_NAME }?.options ?: return false
        // Firebase accepts blank values until it calls its server.
        return listOf<String?>(options.apiKey, options.projectId).none { it.isNullOrBlank() }
    }

    private suspend fun <T> Task<T>.answer(): T? = suspendCancellableCoroutine { continuation ->
        addOnCompleteListener { task ->
            val error = task.exception
            when {
                error != null -> continuation.resumeWithException(
                    FirebaseAnalyticsError.Failed(error.message ?: error.toString())
                )

                task.isCanceled -> continuation.resumeWithException(
                    FirebaseAnalyticsError.Failed("Analytics cancelled the request.")
                )

                else -> continuation.resume(task.result)
            }
        }
    }

    private companion object {
        const val MILLIS_PER_SECOND = 1000.0
    }
}
