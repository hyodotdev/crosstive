package io.github.hyodotdev.crosstive.wifi

import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiNetworkSpecifier
import android.os.Build
import android.os.PatternMatcher
import androidx.annotation.RequiresApi
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine

/** A device's own Wi-Fi, which only this app is connected to. */
internal class JoinedNetwork private constructor(
    val name: String,
    private val connectivity: ConnectivityManager,
    private val callback: ConnectivityManager.NetworkCallback
) {
    fun leave() {
        connectivity.bindProcessToNetwork(null)
        connectivity.unregisterNetworkCallback(callback)
    }

    companion object {
        /** Asks the user, and returns when the app's traffic goes to the device. */
        @RequiresApi(Build.VERSION_CODES.Q)
        suspend fun join(
            connectivity: ConnectivityManager,
            network: WifiCredentials,
            onLost: () -> Unit
        ): JoinedNetwork = suspendCancellableCoroutine { continuation ->
            val callback = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(available: Network) {
                    connectivity.bindProcessToNetwork(available)
                    if (continuation.isActive) {
                        continuation.resume(JoinedNetwork(network.name, connectivity, this))
                    }
                }

                // The user refused, or nothing with this name is near.
                override fun onUnavailable() {
                    if (continuation.isActive) continuation.resumeWithException(WifiError.NotJoined())
                }

                override fun onLost(lost: Network) {
                    connectivity.bindProcessToNetwork(null)
                    connectivity.unregisterNetworkCallback(this)
                    onLost()
                }
            }
            continuation.invokeOnCancellation { connectivity.unregisterNetworkCallback(callback) }
            // Such a network has no internet, and Android would refuse it otherwise.
            val request = NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                .setNetworkSpecifier(specifier(network))
                .build()
            try {
                connectivity.requestNetwork(request, callback)
            } catch (error: RuntimeException) {
                if (continuation.isActive) {
                    continuation.resumeWithException(WifiError.Failed(error.toString()))
                }
            }
        }

        @RequiresApi(Build.VERSION_CODES.Q)
        private fun specifier(network: WifiCredentials) = WifiNetworkSpecifier.Builder().apply {
            if (network.isPrefix == true) {
                setSsidPattern(PatternMatcher(network.name, PatternMatcher.PATTERN_PREFIX))
            } else {
                setSsid(network.name)
                // Android refuses a hidden network of which it knows only the beginning.
                setIsHiddenSsid(network.isHidden == true)
            }
            val password = network.password ?: return@apply
            when (network.securityAndroid) {
                WifiSecurity.WPA3 -> setWpa3Passphrase(password)
                WifiSecurity.WPA2, null -> setWpa2Passphrase(password)
            }
        }.build()
    }
}
