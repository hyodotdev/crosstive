package io.github.hyodotdev.crosstive.agerange

import com.google.android.gms.tasks.Task
import com.google.android.play.agesignals.AgeSignalsAccessRequest
import com.google.android.play.agesignals.AgeSignalsException
import com.google.android.play.agesignals.AgeSignalsManager
import com.google.android.play.agesignals.AgeSignalsManagerFactory
import com.google.android.play.agesignals.AgeSignalsRequest
import com.google.android.play.agesignals.AgeSignalsResult
import com.google.android.play.agesignals.ApplicableAgeFeaturesRequest
import com.google.android.play.agesignals.model.AgeRangeSource
import com.google.android.play.agesignals.model.AgeSignalsErrorCode
import com.google.android.play.agesignals.model.AgeSignalsStatus
import com.google.android.play.agesignals.model.ApplicableAgeFeature
import com.google.android.play.agesignals.model.SignificantChangeStatus
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the AgeRange module, with Play Age Signals. */
class AgeRangeModule : AgeRangeSpec {
    private val manager: AgeSignalsManager by lazy {
        AgeSignalsManagerFactory.create(Crosstive.applicationContext)
    }

    override suspend fun requirements(): List<AgeRequirement> {
        val request = ApplicableAgeFeaturesRequest.builder().build()
        val features = manager.getApplicableAgeFeatures(request).result().features()
        return if (ApplicableAgeFeature.MANDATORY_SHARING in
            features
        ) {
            listOf(AgeRequirement.AGE_RANGE)
        } else {
            emptyList()
        }
    }

    override suspend fun request(ages: List<UInt>): UserAge? {
        val sorted = ages.distinct().sorted()
        // Google Play has its own ages; the same mistake fails on both platforms.
        if (sorted.size !in 1..3 || sorted.zipWithNext().any { (age, next) -> next - age < 2u }) {
            throw AgeRangeError.InvalidInput("Give 1 to 3 ages, each 2 or more apart.")
        }
        val access = withContext(Dispatchers.Main) {
            val activity = Crosstive.currentActivity ?: throw AgeRangeError.Busy()
            manager.requestAgeSignalsAccess(AgeSignalsAccessRequest.builder().setActivity(activity).build())
        }.result()
        return when (access.ageSignalsStatus()) {
            AgeSignalsStatus.SHARED ->
                manager.checkAgeSignals(AgeSignalsRequest.builder().build()).result().toUserAge()

            AgeSignalsStatus.VERIFICATION_REQUIRED -> throw AgeRangeError.VerificationRequired()

            else -> null
        }
    }

    private fun AgeSignalsResult.toUserAge(): UserAge? {
        val lower = ageLower() ?: return null
        return UserAge(
            atLeast = lower.toUInt(),
            // Google Play counts the last year in.
            under = ageUpper()?.let { it.toUInt() + 1u },
            source = when (ageRangeSource()) {
                AgeRangeSource.TIER_A -> AgeSource.USER
                AgeRangeSource.TIER_B -> AgeSource.GUARDIAN
                AgeRangeSource.TIER_C -> AgeSource.ESTIMATED
                AgeRangeSource.TIER_D -> AgeSource.VERIFIED
                else -> null
            },
            limitsCommunicationIOS = null,
            changeApprovalAndroid = when (significantChangeStatus()) {
                SignificantChangeStatus.APPROVED -> ChangeApproval.APPROVED
                SignificantChangeStatus.PENDING -> ChangeApproval.PENDING
                SignificantChangeStatus.DECLINED -> ChangeApproval.DECLINED
                else -> null
            },
            installIdAndroid = installId()
        )
    }

    private suspend fun <T> Task<T>.result(): T = suspendCancellableCoroutine { continuation ->
        addOnSuccessListener { continuation.resume(it) }
        addOnFailureListener { continuation.resumeWithException(it.toModuleError()) }
    }

    private fun Exception.toModuleError(): AgeRangeError = when ((this as? AgeSignalsException)?.errorCode) {
        AgeSignalsErrorCode.API_NOT_AVAILABLE,
        AgeSignalsErrorCode.PLAY_STORE_NOT_FOUND,
        AgeSignalsErrorCode.PLAY_SERVICES_NOT_FOUND,
        AgeSignalsErrorCode.CANNOT_BIND_TO_SERVICE,
        AgeSignalsErrorCode.PLAY_STORE_VERSION_OUTDATED,
        AgeSignalsErrorCode.PLAY_SERVICES_VERSION_OUTDATED,
        AgeSignalsErrorCode.APP_NOT_OWNED -> AgeRangeError.PlayUnavailable()

        AgeSignalsErrorCode.DEVICE_NOT_SUPPORTED -> AgeRangeError.Unavailable()

        AgeSignalsErrorCode.NETWORK_ERROR,
        AgeSignalsErrorCode.CLIENT_TRANSIENT_ERROR -> AgeRangeError.Network()

        else -> AgeRangeError.Failed(message ?: toString())
    }
}
