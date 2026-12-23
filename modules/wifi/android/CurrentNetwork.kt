package io.github.hyodotdev.crosstive.wifi

import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiInfo
import android.net.wifi.WifiManager
import android.os.Build
import androidx.annotation.RequiresApi
import kotlin.coroutines.resume
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

/** What Android calls a network whose name the app may not know. */
private const val UNKNOWN = "<unknown ssid>"

internal suspend fun currentNetwork(connectivity: ConnectivityManager, wifi: WifiManager): WifiNetwork? {
    val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        // Without Wi-Fi, nothing is reported.
        withTimeoutOrNull(1000) { wifiInfo(connectivity) }
    } else {
        @Suppress("DEPRECATION")
        wifi.connectionInfo
    }
    val name = info?.ssid?.takeIf { it != UNKNOWN } ?: return null
    return WifiNetwork(
        name = name.removeSurrounding("\""),
        accessPoint = info.bssid.orEmpty(),
        strengthAndroid = strength(wifi, info.rssi)
    )
}

/** The only way to a name since Android 12: a callback that says it wants the location. */
@RequiresApi(Build.VERSION_CODES.S)
private suspend fun wifiInfo(connectivity: ConnectivityManager): WifiInfo? =
    suspendCancellableCoroutine { continuation ->
        val callback = object : ConnectivityManager.NetworkCallback(FLAG_INCLUDE_LOCATION_INFO) {
            override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) {
                if (!continuation.isActive) return
                connectivity.unregisterNetworkCallback(this)
                continuation.resume(capabilities.transportInfo as? WifiInfo)
            }
        }
        continuation.invokeOnCancellation { connectivity.unregisterNetworkCallback(callback) }
        val request = NetworkRequest.Builder().addTransportType(NetworkCapabilities.TRANSPORT_WIFI).build()
        connectivity.registerNetworkCallback(request, callback)
    }

private fun strength(wifi: WifiManager, rssi: Int): Double =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        wifi.calculateSignalLevel(rssi).toDouble() / wifi.maxSignalLevel
    } else {
        @Suppress("DEPRECATION")
        WifiManager.calculateSignalLevel(rssi, 5) / 4.0
    }
