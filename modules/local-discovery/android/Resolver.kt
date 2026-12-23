package io.github.hyodotdev.crosstive.localdiscovery

import android.content.Context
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
internal class Resolver(private val context: Context, private val manager: NsdManager) {
    /** Before Android 14 the system answers one question at a time. */
    private val one = Mutex()

    /** Takes the next question before Android 14. Nothing while the last one still waits for its answer. */
    private var free: NsdManager? = manager

    /** Questions whose time was up. Android does not end them, so asking again waits for the same one. */
    private val late = mutableMapOf<Service, CompletableDeferred<ServiceAddress>>()

    suspend fun resolve(service: Service): ServiceAddress {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            return one.withLock { ask(service) }
        }
        return withTimeoutOrNull(TIMEOUT) { follow(service.info) } ?: throw LocalDiscoveryError.NotFound()
    }

    private val Service.info
        get() = NsdServiceInfo().also {
            it.serviceName = name
            it.serviceType = serviceType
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

    private suspend fun ask(service: Service): ServiceAddress {
        val running = late[service]?.takeIf { it.isActive }
        val answer = running ?: begin(service)
        withTimeoutOrNull(TIMEOUT) { answer.await() }?.let { return it }
        if (running == null) {
            late[service] = answer
            free = null
        }
        throw LocalDiscoveryError.NotFound()
    }

    @Suppress("DEPRECATION")
    private fun begin(service: Service): CompletableDeferred<ServiceAddress> {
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
        // Each context has a manager of its own.
        val manager = free ?: context.createConfigurationContext(context.resources.configuration)
            .getSystemService(NsdManager::class.java).also { free = it }
        allowed { manager.resolveService(service.info, listener) }
        return answer
    }

    private fun address(info: NsdServiceInfo, hosts: List<InetAddress>): ServiceAddress? {
        val host = hosts.firstOrNull { it is Inet4Address } ?: hosts.firstOrNull() ?: return null
        val details = info.attributes.mapNotNull { (name, value) ->
            // A value that is no text holds the character for unreadable bytes.
            value.orEmpty().decodeToString().takeIf { '\uFFFD' !in it }?.let { name to it }
        }
        val text = host.hostAddress.orEmpty()
        return ServiceAddress(
            // A link-local address leads nowhere without the interface behind the `%`.
            if (host.isLinkLocalAddress) text else text.substringBefore('%'),
            info.port.toUShort(),
            details.toMap()
        )
    }

    private fun ByteArray?.orEmpty() = this ?: ByteArray(0)

    private companion object {
        const val TIMEOUT = 10_000L
    }
}
