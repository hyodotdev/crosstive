package io.github.hyodotdev.crosstive.device

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.biometrics.BiometricPrompt
import android.os.BatteryManager
import android.os.Build
import android.os.CancellationSignal
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.suspendCancellableCoroutine

/** The Kotlin implementation of the Device module. */
class DeviceModule : DeviceSpec {
    private val context: Context
        get() = Crosstive.applicationContext

    override fun model(): String = Build.MODEL

    override fun system() = SystemInfo(name = "Android", version = Build.VERSION.RELEASE)

    override fun sdkIntAndroid() = Build.VERSION.SDK_INT.toUInt()

    /** Android's own emulator runs on the virtual boards `ranchu` and, before it, `goldfish`. */
    override fun isSimulator(): Boolean = Build.HARDWARE in setOf("ranchu", "goldfish")

    override fun battery(): BatteryState =
        // The system keeps the last battery broadcast; a null receiver reads it.
        batteryState(context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED)))

    override fun batteryChanged(): Flow<BatteryState> = callbackFlow {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                trySend(batteryState(intent))
            }
        }
        context.registerReceiver(receiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        awaitClose { context.unregisterReceiver(receiver) }
    }
        // The broadcast also reports voltage and temperature, and registering
        // delivers the current state once.
        .distinctUntilChanged()
        .drop(1)

    override suspend fun authenticate(reason: String): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) throw DeviceError.BiometricsUnavailable()
        // The system refuses a prompt with no text.
        if (reason.isEmpty()) throw DeviceError.AuthenticationFailed("`reason` is empty.")
        return suspendCancellableCoroutine { continuation ->
            // The system can report a cancellation after the cancel button.
            fun settle(outcome: Result<Boolean>) {
                if (continuation.isActive) continuation.resumeWith(outcome)
            }
            val cancellation = CancellationSignal()
            continuation.invokeOnCancellation { cancellation.cancel() }

            val prompt = BiometricPrompt.Builder(context)
                .setTitle(reason)
                .setNegativeButton(context.getString(android.R.string.cancel), context.mainExecutor) { _, _ ->
                    settle(Result.success(false))
                }
                .build()
            prompt.authenticate(
                cancellation,
                context.mainExecutor,
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        settle(Result.success(true))
                    }

                    // `onAuthenticationFailed` is a biometric that did not
                    // match; the prompt stays open, so it is not an outcome.

                    override fun onAuthenticationError(code: Int, message: CharSequence) {
                        settle(
                            when (code) {
                                BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED,
                                BiometricPrompt.BIOMETRIC_ERROR_CANCELED -> Result.success(false)

                                BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT,
                                BiometricPrompt.BIOMETRIC_ERROR_HW_UNAVAILABLE ->
                                    Result.failure(DeviceError.BiometricsUnavailable())

                                BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS ->
                                    Result.failure(DeviceError.BiometricsNotEnrolled())

                                else -> Result.failure(DeviceError.AuthenticationFailed(message.toString()))
                            }
                        )
                    }
                }
            )
        }
    }

    private fun batteryState(intent: Intent?): BatteryState {
        val level = intent?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
        val scale = intent?.getIntExtra(BatteryManager.EXTRA_SCALE, -1) ?: -1
        return BatteryState(
            level = if (level < 0 || scale <= 0) null else level.toFloat() / scale,
            charging = (intent?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0
        )
    }
}
