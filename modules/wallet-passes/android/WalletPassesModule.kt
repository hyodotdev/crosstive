package io.github.hyodotdev.crosstive.walletpasses

import android.content.Intent
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.pay.Pay
import com.google.android.gms.pay.PayApiAvailabilityStatus
import com.google.android.gms.pay.PayClient
import io.github.hyodotdev.crosstive.CallOrder
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.Stops
import kotlin.coroutines.resume
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex

/** The Kotlin implementation of the WalletPasses module. */
class WalletPassesModule : WalletPassesSpec {
    /** Held while Google's screen is open. */
    private val open = Mutex()
    private val reloads = Stops()

    override suspend fun canAdd(): Boolean = suspendCancellableCoroutine { continuation ->
        Pay.getClient(Crosstive.applicationContext)
            .getPayApiAvailabilityStatus(PayClient.RequestType.SAVE_PASSES)
            .addOnCompleteListener {
                // It fails where Google Play services are missing or too old.
                val status = try {
                    it.getResult(ApiException::class.java)
                } catch (_: ApiException) {
                    PayApiAvailabilityStatus.NOT_ELIGIBLE
                }
                continuation.resume(status == PayApiAvailabilityStatus.AVAILABLE)
            }
    }

    override suspend fun addAndroid(jwt: String): Boolean {
        val call = CallOrder.current()
        if (jwt.count { it == '.' } != 2) throw WalletPassesError.InvalidInput("It is no signed token.")
        if (!canAdd()) throw WalletPassesError.Unavailable()
        if (reloads.cameAfter(call) || !open.tryLock()) throw WalletPassesError.Busy()
        try {
            val activity = Crosstive.currentActivity ?: throw WalletPassesError.Busy()
            val result = CompletableDeferred<Boolean>()
            PassActivity.result = result
            activity.startActivity(Intent(activity, PassActivity::class.java).putExtra(PassActivity.JWT, jwt))
            return result.await()
        } finally {
            PassActivity.result = null
            open.unlock()
        }
    }

    override fun javaScriptStopped() {
        reloads.add()
    }
}
