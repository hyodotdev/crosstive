package io.github.hyodotdev.crosstive.wifi

import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.net.wifi.WifiNetworkSpecifier
import android.os.Build
import android.os.PatternMatcher
import androidx.annotation.RequiresApi
import kotlinx.coroutines.CompletableDeferred

/** A device's own Wi-Fi, which only this app is connected to, from the question to the user on. */
internal class JoinedNetwork(
    private val connectivity: ConnectivityManager,
    private val network: WifiCredentials,
    private val lost: () -> Unit
) : ConnectivityManager.NetworkCallback() {
    val name get() = network.name

    private val joined = CompletableDeferred<Unit>()
    private var isOver = false

    /** Asks the user, and returns when the app's traffic goes to the device. */
    @RequiresApi(Build.VERSION_CODES.Q)
    suspend fun join() {
        // Such a network has no internet, and Android would refuse it otherwise.
        val request = NetworkRequest.Builder()
            .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
            .removeCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            .setNetworkSpecifier(specifier())
            .build()
        try {
            connectivity.requestNetwork(request, this)
        } catch (error: RuntimeException) {
            throw WifiError.Failed(error.toString())
        }
        joined.await()
    }

    /** Ends the connection, or the question while the user has not answered. */
    fun leave() {
        end()
    }

    @Synchronized
    override fun onAvailable(network: Network) {
        if (isOver) return
        connectivity.bindProcessToNetwork(network)
        joined.complete(Unit)
    }

    /** The user refused, or nothing with this name is near. */
    override fun onUnavailable() {
        joined.completeExceptionally(WifiError.NotJoined())
    }

    override fun onLost(network: Network) {
        if (end()) lost()
    }

    /** Returns whether it was still there. */
    @Synchronized
    private fun end(): Boolean {
        if (isOver) return false
        isOver = true
        connectivity.bindProcessToNetwork(null)
        // Android throws for a request that it did not take.
        runCatching { connectivity.unregisterNetworkCallback(this) }
        joined.completeExceptionally(WifiError.NotJoined())
        return true
    }

    @RequiresApi(Build.VERSION_CODES.Q)
    private fun specifier() = WifiNetworkSpecifier.Builder().apply {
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
