package io.github.hyodotdev.crosstive.localdiscovery

import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.provider.Settings
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.CallOrder
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.Stops
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** The Kotlin implementation of the LocalDiscovery module. */
class LocalDiscoveryModule : LocalDiscoverySpec {
    private val context get() = Crosstive.applicationContext
    private val manager by lazy { context.getSystemService(NsdManager::class.java) }
    private val resolver by lazy { Resolver(context, manager) }

    private val found = Broadcast<Service>(waits = true)
    private val lost = Broadcast<Service>(waits = true)
    private val searches = ConcurrentHashMap<String, Search>()
    private val announcements = ConcurrentHashMap<Service, Registration>()

    /** An announcement that replaces another one waits until that one began. */
    private val turn = Mutex()

    /** For what still begins while the JavaScript that asked for it ends. */
    private val reloads = Stops()

    override suspend fun startSearch(serviceType: String) {
        val call = CallOrder.current()
        requireType(serviceType)
        val search = Search(manager, serviceType, found::send, lost::send)
        searches.putIfAbsent(serviceType, search)?.let { return it.awaitStart() }
        try {
            search.start()
        } catch (error: LocalDiscoveryError) {
            searches.remove(serviceType, search)
            throw error
        }
        if (reloads.cameAfter(call) && searches.remove(serviceType, search)) search.stop()
    }

    override suspend fun stopSearch(serviceType: String) {
        searches.remove(serviceType)?.stop()
        // The next listener wants the services of its own search.
        for (services in listOf(found, lost)) services.forget { it.serviceType == serviceType }
    }

    override suspend fun resolve(service: Service): ServiceAddress {
        requireType(service.serviceType)
        return resolver.resolve(service)
    }

    override suspend fun announce(options: Announcement): Service {
        val call = CallOrder.current()
        requireType(options.serviceType)
        val name = options.name
            ?: Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME)
            ?: Build.MODEL
        if (name.isEmpty()) throw LocalDiscoveryError.InvalidInput("The name is empty.")
        if (options.port == 0.toUShort()) throw LocalDiscoveryError.InvalidInput("The port is 0.")
        val registration = Registration(manager, listOf(name, options.serviceType, options.port))
        val service = try {
            val info = NsdServiceInfo().apply {
                serviceName = name
                serviceType = options.serviceType
                port = options.port.toInt()
                options.details?.forEach { (key, value) -> setAttribute(key, value) }
            }
            turn.withLock {
                // Both would stay, the new one as `Name (2)`.
                announcements.filterValues { it.asked == registration.asked }.forEach { (service, before) ->
                    announcements.remove(service)
                    before.end()
                }
                Service(registration.start(info), options.serviceType).also {
                    announcements[it] = registration
                }
            }
        } catch (error: IllegalArgumentException) {
            // Such as a detail that is too long, or a name of one with `=`.
            throw LocalDiscoveryError.InvalidInput(error.message ?: "Android refused the service.")
        }
        if (reloads.cameAfter(call)) stopAnnouncing(service)
        return service
    }

    override suspend fun stopAnnouncing(service: Service) {
        announcements.remove(service)?.stop()
    }

    override fun found(): Flow<Service> = found.flow

    override fun lost(): Flow<Service> = lost.flow

    /** The next JavaScript starts with nothing running. */
    override fun javaScriptStopped() {
        reloads.add()
        searches.keys.mapNotNull(searches::remove).forEach(Search::stop)
        announcements.keys.mapNotNull(announcements::remove).forEach(Registration::stop)
        for (services in listOf(found, lost)) services.forget { true }
    }

    private fun requireType(type: String) {
        if (!TYPE.matches(type)) {
            throw LocalDiscoveryError.InvalidInput(
                "`$type` is no service type, such as `_http._tcp`."
            )
        }
    }

    private companion object {
        /** What the systems take, such as `_ipp._tcp`. */
        val TYPE = Regex("_[A-Za-z0-9]([A-Za-z0-9-]{0,13}[A-Za-z0-9])?\\._(tcp|udp)")
    }
}
