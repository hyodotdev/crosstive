package io.github.hyodotdev.crosstive.localdiscovery

import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.provider.Settings
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.flow.Flow

/** The Kotlin implementation of the LocalDiscovery module. */
class LocalDiscoveryModule : LocalDiscoverySpec {
    private val context get() = Crosstive.applicationContext
    private val manager by lazy { context.getSystemService(NsdManager::class.java) }
    private val resolver by lazy { Resolver(manager) }

    private val found = Broadcast<Service>(waits = true)
    private val lost = Broadcast<Service>(waits = true)
    private val searches = ConcurrentHashMap<String, Search>()
    private val announcements = ConcurrentHashMap<Service, Registration>()

    override suspend fun startSearch(serviceType: String) {
        requireType(serviceType)
        val search = Search(manager, serviceType, found::send, lost::send)
        if (searches.putIfAbsent(serviceType, search) != null) return
        try {
            search.start()
        } catch (error: LocalDiscoveryError) {
            searches.remove(serviceType, search)
            throw error
        }
    }

    override suspend fun stopSearch(serviceType: String) {
        searches.remove(serviceType)?.stop()
    }

    override suspend fun resolve(service: Service): ServiceAddress {
        requireType(service.serviceType)
        return resolver.resolve(service)
    }

    override suspend fun announce(options: Announcement): Service {
        requireType(options.serviceType)
        val info = NsdServiceInfo().apply {
            serviceName = options.name
                ?: Settings.Global.getString(context.contentResolver, Settings.Global.DEVICE_NAME)
                ?: Build.MODEL
            serviceType = options.serviceType
            port = options.port.toInt()
            options.details?.forEach { (name, value) -> setAttribute(name, value) }
        }
        val registration = Registration(manager)
        val service = Service(registration.start(info), options.serviceType)
        announcements[service] = registration
        return service
    }

    override suspend fun stopAnnouncing(service: Service) {
        announcements.remove(service)?.stop()
    }

    override fun found(): Flow<Service> = found.flow

    override fun lost(): Flow<Service> = lost.flow

    /** The next JavaScript starts with nothing running. */
    override fun javaScriptStopped() {
        searches.keys.mapNotNull(searches::remove).forEach(Search::stop)
        announcements.keys.mapNotNull(announcements::remove).forEach(Registration::stop)
    }

    private fun requireType(type: String) {
        if (!TYPE.matches(type)) throw LocalDiscoveryError.InvalidType()
    }

    private companion object {
        /** What the systems take, such as `_ipp._tcp`. */
        val TYPE = Regex("_[A-Za-z0-9]([A-Za-z0-9-]{0,13}[A-Za-z0-9])?\\._(tcp|udp)")
    }
}
