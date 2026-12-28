package io.github.hyodotdev.crosstive.payments

import android.app.Activity
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.tasks.Task
import com.google.android.gms.wallet.IsReadyToPayRequest
import com.google.android.gms.wallet.PaymentData
import com.google.android.gms.wallet.PaymentDataRequest
import com.google.android.gms.wallet.PaymentsClient
import com.google.android.gms.wallet.Wallet
import com.google.android.gms.wallet.WalletConstants
import com.google.android.gms.wallet.contract.ApiTaskResult
import com.google.android.gms.wallet.contract.TaskResultContracts.GetPaymentDataResult
import io.github.hyodotdev.crosstive.CallOrder
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.Stops
import java.util.UUID
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Payments module. */
class PaymentsModule : PaymentsSpec {
    /** Held while the sheet is open. */
    private val open = Mutex()
    private val reloads = Stops()

    override suspend fun readiness(options: ReadinessOptions?): PayReadiness {
        val client = client(options?.testAndroid == true)
        val networks = options?.networks
        return when {
            !isReady(client, networks, needsCard = false) -> PayReadiness.UNAVAILABLE
            isReady(client, networks, needsCard = true) -> PayReadiness.READY
            else -> PayReadiness.NEEDS_CARD
        }
    }

    override suspend fun pay(request: PaymentRequest): Payment? {
        val call = CallOrder.current()
        val google = request.google
            ?: throw PaymentsError.InvalidInput("`google` is missing, which Google Pay needs.")
        val json = GooglePayJson.request(request, google)
        val client = client(google.test == true)
        if (!isReady(client, request.networks, needsCard = false)) throw PaymentsError.Unavailable()
        if (!open.tryLock()) throw PaymentsError.Busy()
        try {
            val result = withContext(Dispatchers.Main) {
                val activity = Crosstive.currentActivity as? ComponentActivity ?: throw PaymentsError.Busy()
                show(activity, client.loadPaymentData(PaymentDataRequest.fromJson(json)), call)
            } ?: throw PaymentsError.Failed("Android replaced the app's activity and lost the result.")
            return when (result.status.statusCode) {
                CommonStatusCodes.SUCCESS ->
                    result.result?.let { GooglePayJson.payment(it.toJson(), request) }

                CommonStatusCodes.CANCELED -> null

                else -> {
                    val text = result.status.statusMessage
                        ?: CommonStatusCodes.getStatusCodeString(result.status.statusCode)
                    throw PaymentsError.Failed("$text (${result.status.statusCode})")
                }
            }
        } finally {
            open.unlock()
        }
    }

    /** Google's sheet closes as soon as the user agrees. */
    override suspend fun finish(paid: Boolean) = Unit

    override fun javaScriptStopped() {
        reloads.add()
    }

    private fun client(isTest: Boolean): PaymentsClient {
        val environment =
            if (isTest) WalletConstants.ENVIRONMENT_TEST else WalletConstants.ENVIRONMENT_PRODUCTION
        val options = Wallet.WalletOptions.Builder().setEnvironment(environment).build()
        return Wallet.getPaymentsClient(Crosstive.applicationContext, options)
    }

    private suspend fun isReady(
        client: PaymentsClient,
        networks: List<CardNetwork>?,
        needsCard: Boolean
    ): Boolean = suspendCancellableCoroutine { continuation ->
        client.isReadyToPay(IsReadyToPayRequest.fromJson(GooglePayJson.readiness(networks, needsCard)))
            .addOnCompleteListener {
                // It fails where Google Play services lacks Google Pay.
                val ready = try {
                    it.getResult(ApiException::class.java)
                } catch (_: ApiException) {
                    false
                }
                continuation.resume(ready == true)
            }
    }

    /** Opens the sheet and returns its result, or `null` when its activity went away. */
    private suspend fun show(
        activity: ComponentActivity,
        task: Task<PaymentData>,
        call: Long
    ): ApiTaskResult<PaymentData>? {
        // The launcher takes only a task that is done: it holds the sheet to open.
        suspendCancellableCoroutine { continuation ->
            task.addOnCompleteListener { continuation.resume(Unit) }
        }
        if (reloads.cameAfter(call)) throw PaymentsError.Busy()
        // It went away while the sheet loaded, and would never tell a result.
        if (activity.isDestroyed) return null
        return suspendCancellableCoroutine { continuation ->
            lateinit var launcher: ActivityResultLauncher<Task<PaymentData>>
            lateinit var destroyed: LifecycleEventObserver

            fun finish(result: ApiTaskResult<PaymentData>?) {
                launcher.unregister()
                activity.lifecycle.removeObserver(destroyed)
                if (continuation.isActive) continuation.resume(result)
            }
            launcher = activity.activityResultRegistry.register(
                "crosstive-payments-${UUID.randomUUID()}",
                GetPaymentDataResult(),
                ::finish
            )
            // A recreated activity never receives the result, and the module would stay busy.
            destroyed = LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_DESTROY) finish(null)
            }
            activity.lifecycle.addObserver(destroyed)
            continuation.invokeOnCancellation {
                (activity as Activity).runOnUiThread {
                    launcher.unregister()
                    activity.lifecycle.removeObserver(destroyed)
                }
            }
            launcher.launch(task)
        }
    }
}
