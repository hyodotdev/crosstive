package io.github.hyodotdev.crosstive.network

import android.Manifest
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.os.Build
import android.provider.Settings
import android.telephony.SubscriptionManager
import android.telephony.TelephonyManager
import io.github.hyodotdev.crosstive.Crosstive
import java.net.Inet4Address
import java.util.Locale
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop

/** The Kotlin implementation of the Network module. */
class NetworkModule : NetworkSpec {
    private val context: Context
        get() = Crosstive.applicationContext

    private val manager: ConnectivityManager
        get() = context.getSystemService(ConnectivityManager::class.java)

    override suspend fun state(): NetworkState {
        // Null when there is no network, and when the system blocks it for this app.
        val active = manager.activeNetwork ?: return state(null)
        return state(manager.getNetworkCapabilities(active))
    }

    override suspend fun ipAddress(): String? {
        val active = manager.activeNetwork ?: return null
        val addresses = manager.getLinkProperties(active)?.linkAddresses.orEmpty()
            .map { it.address }
            .filterNot { it.isLinkLocalAddress || it.isLoopbackAddress }
        val chosen = addresses.firstOrNull { it is Inet4Address } ?: addresses.firstOrNull()
        // An IPv6 address may carry its interface after `%`.
        return chosen?.hostAddress?.substringBefore('%')
    }

    override suspend fun isAirplaneModeAndroid(): Boolean =
        Settings.Global.getInt(context.contentResolver, Settings.Global.AIRPLANE_MODE_ON, 0) != 0

    override suspend fun cellular(): CellularNetwork? {
        val phone = context.getSystemService(TelephonyManager::class.java)
            .createForSubscriptionId(SubscriptionManager.getDefaultDataSubscriptionId())
        // Empty while the phone is in no network, and on a device without a radio.
        val operator = phone.networkOperator.orEmpty().ifEmpty { return null }
        return CellularNetwork(
            generation = generation(phone),
            carrierAndroid = phone.networkOperatorName.orEmpty().ifEmpty { null },
            countryAndroid = phone.networkCountryIso.orEmpty().uppercase(Locale.ROOT).ifEmpty { null },
            operatorCodeAndroid = operator
        )
    }

    private fun generation(phone: TelephonyManager): CellularGeneration? {
        // Before Android 13 this needs a permission the user must grant, which the module never asks.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            context.checkSelfPermission(Manifest.permission.READ_BASIC_PHONE_STATE) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            return null
        }
        return when (phone.dataNetworkType) {
            TelephonyManager.NETWORK_TYPE_NR -> CellularGeneration.FIFTH

            TelephonyManager.NETWORK_TYPE_LTE -> CellularGeneration.FOURTH

            TelephonyManager.NETWORK_TYPE_UMTS, TelephonyManager.NETWORK_TYPE_HSDPA,
            TelephonyManager.NETWORK_TYPE_HSUPA, TelephonyManager.NETWORK_TYPE_HSPA,
            TelephonyManager.NETWORK_TYPE_HSPAP, TelephonyManager.NETWORK_TYPE_TD_SCDMA
            -> CellularGeneration.THIRD

            TelephonyManager.NETWORK_TYPE_GPRS, TelephonyManager.NETWORK_TYPE_EDGE,
            TelephonyManager.NETWORK_TYPE_GSM -> CellularGeneration.SECOND

            else -> null
        }
    }

    override fun changed(): Flow<NetworkState> = callbackFlow {
        val callback = object : ConnectivityManager.NetworkCallback() {
            private var network: Network? = null
            private var capabilities: NetworkCapabilities? = null
            private var blocked = false

            /** From Android 10 a new network's blocked status follows its capabilities; wait for both. */
            private var waitingForBlocked = false

            @Synchronized
            override fun onAvailable(network: Network) {
                waitingForBlocked = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                // Android 7 does not tell the capabilities of a network it falls back to.
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                    manager.getNetworkCapabilities(network)?.let { onCapabilitiesChanged(network, it) }
                }
            }

            override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) = update {
                if (network != this.network) blocked = false
                this.network = network
                this.capabilities = capabilities
            }

            override fun onBlockedStatusChanged(network: Network, blocked: Boolean) = update {
                if (network == this.network) this.blocked = blocked
                waitingForBlocked = false
            }

            // A network that another one replaced as the default may be lost after the change.
            override fun onLost(network: Network) = update {
                if (network == this.network) {
                    this.network = null
                    capabilities = null
                    blocked = false
                    waitingForBlocked = false
                }
            }

            /** Called on the system's thread for the callback and on the main thread for Data Saver. */
            @Synchronized
            fun update(change: () -> Unit = {}) {
                change()
                if (!waitingForBlocked) trySend(state(capabilities.takeUnless { blocked }))
            }
        }
        val dataSaver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) = callback.update()
        }
        send(state())
        manager.registerDefaultNetworkCallback(callback)
        val filter = IntentFilter(ConnectivityManager.ACTION_RESTRICT_BACKGROUND_CHANGED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(dataSaver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(dataSaver, filter)
        }
        awaitClose {
            manager.unregisterNetworkCallback(callback)
            context.unregisterReceiver(dataSaver)
        }
    }
        // Registering reports the current network again, and capabilities change in ways the state does not show.
        .distinctUntilChanged()
        // The state at subscription is where changes start from, not a change.
        .drop(1)

    private fun state(capabilities: NetworkCapabilities?): NetworkState {
        if (capabilities == null ||
            !capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
        ) {
            return NetworkState(
                connected = false,
                internetReachable = false,
                kind = NetworkKind.NONE,
                expensive = false,
                constrained = false
            )
        }
        val free = capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED) ||
            (
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.R &&
                    capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_TEMPORARILY_NOT_METERED)
                )
        val metered = !free
        return NetworkState(
            connected = true,
            // Validated: the system reached its check server, so no captive portal stands in between.
            internetReachable = capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED),
            kind = kind(capabilities),
            expensive = metered,
            // Data Saver limits this app on metered networks only, and not when the user exempted it.
            constrained = metered &&
                manager.restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED
        )
    }

    // A VPN's capabilities also carry the transport of the network under it, so it is checked first.
    private fun kind(capabilities: NetworkCapabilities): NetworkKind {
        val usb = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_USB)
        return when {
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN) -> NetworkKind.VPN
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> NetworkKind.WIFI
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> NetworkKind.CELLULAR
            capabilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) || usb -> NetworkKind.ETHERNET
            else -> NetworkKind.OTHER
        }
    }
}
