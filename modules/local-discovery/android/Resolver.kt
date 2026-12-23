package io.github.hyodotdev.crosstive.localdiscovery

import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import androidx.annotation.RequiresApi
import java.net.Inet4Address
import java.net.InetAddress
import java.util.concurrent.Executor
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/** Asks services where they are. */
internal class Resolver(private val manager: NsdManager) {
    /** Before Android 14 the system answers one question at a time. */
    private val one = Mutex()

    suspend fun resolve(service: Service): ServiceAddress {
        val info = NsdServiceInfo().apply {
            serviceName = service.name
            serviceType = service.serviceType
        }
        return withTimeoutOrNull(TIMEOUT) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                follow(info)
            } else {
                one.withLock { ask(info) }
            }
        } ?: throw LocalDiscoveryError.NotFound()
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private suspend fun follow(info: NsdServiceInfo): ServiceAddress {
        val answer = CompletableDeferred<ServiceAddress>()
        val callback = object : NsdManager.ServiceInfoCallback {
            override fun onServiceUpdated(info: NsdServiceInfo) {
                address(info, info.hostAddresses)?.let(answer::complete)
            }

            override fun onServiceInfoCallbackRegistrationFailed(code: Int) {
                answer.completeExceptionally(reason(code))
            }

            override fun onServiceLost() = Unit

            override fun onServiceInfoCallbackUnregistered() = Unit
        }
        allowed { manager.registerServiceInfoCallback(info, Executor(Runnable::run), callback) }
        try {
            return answer.await()
        } finally {
            // Android throws when the registration failed.
            runCatching { manager.unregisterServiceInfoCallback(callback) }
        }
    }

    @Suppress("DEPRECATION")
    private suspend fun ask(info: NsdServiceInfo): ServiceAddress {
        val answer = CompletableDeferred<ServiceAddress>()
        val listener = object : NsdManager.ResolveListener {
            override fun onServiceResolved(info: NsdServiceInfo) {
                address(info, listOfNotNull(info.host))?.let(answer::complete)
            }

            override fun onResolveFailed(info: NsdServiceInfo, code: Int) {
                // Its other codes say that Android could not even ask.
                val isMissing = code == NsdManager.FAILURE_INTERNAL_ERROR
                answer.completeExceptionally(if (isMissing) LocalDiscoveryError.NotFound() else reason(code))
            }
        }
        allowed { manager.resolveService(info, listener) }
        return answer.await()
    }

    private fun address(info: NsdServiceInfo, hosts: List<InetAddress>): ServiceAddress? {
        val host = hosts.firstOrNull { it is Inet4Address } ?: hosts.firstOrNull() ?: return null
        val details = info.attributes.mapNotNull { (name, value) ->
            // A value that is no text holds the character for unreadable bytes.
            value.orEmpty().decodeToString().takeIf { '\uFFFD' !in it }?.let { name to it }
        }
        return ServiceAddress(
            host.hostAddress.orEmpty().substringBefore('%'),
            info.port.toUShort(),
            details.toMap()
        )
    }

    private fun ByteArray?.orEmpty() = this ?: ByteArray(0)

    private companion object {
        const val TIMEOUT = 10_000L
    }
}
