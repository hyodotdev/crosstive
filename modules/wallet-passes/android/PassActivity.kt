package io.github.hyodotdev.crosstive.walletpasses

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import com.google.android.gms.pay.Pay
import com.google.android.gms.pay.PayClient
import kotlinx.coroutines.CompletableDeferred

/** An empty screen below Google's, because Google hands its result only to an activity. */
class PassActivity : Activity() {
    /** The call that opened this screen. Android may end it after the next one opened. */
    private var answer: CompletableDeferred<Boolean>? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val jwt = intent.getStringExtra(JWT)
        answer = result
        // Made again after the app was gone, nobody waits any more.
        if (jwt == null || answer == null) return finish()
        if (savedInstanceState == null) Pay.getClient(this).savePassesJwt(jwt, this, REQUEST)
    }

    @Deprecated("Google's wallet library has no other way to tell its result.")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        when (resultCode) {
            RESULT_OK -> answer?.complete(true)

            RESULT_CANCELED -> answer?.complete(false)

            else -> {
                val message = data?.getStringExtra(PayClient.EXTRA_API_ERROR_MESSAGE)
                    ?: "Google Wallet reported $resultCode."
                answer?.completeExceptionally(
                    if (resultCode == PayClient.SavePassesResult.SAVE_ERROR) {
                        WalletPassesError.InvalidInput(message)
                    } else {
                        WalletPassesError.Failed(message)
                    }
                )
            }
        }
        finish()
    }

    override fun onDestroy() {
        super.onDestroy()
        // Closed from outside. Does nothing after an answer.
        if (isFinishing) answer?.complete(false)
    }

    internal companion object {
        const val JWT = "jwt"
        private const val REQUEST = 1

        /** Who waits for the answer. */
        @Volatile
        var result: CompletableDeferred<Boolean>? = null
    }
}
