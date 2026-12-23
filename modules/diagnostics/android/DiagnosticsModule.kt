package io.github.hyodotdev.crosstive.diagnostics

import android.app.ActivityManager
import android.os.Debug
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Diagnostics module. The app's process creates it before JavaScript starts. */
class DiagnosticsModule : DiagnosticsSpec {
    private val store = ReportStore(Crosstive.applicationContext)
    private val start = StartTimes()

    init {
        CrashWatcher(store).begin()
    }

    /** Reads why earlier processes ended, once for each process. */
    private val exits = Crosstive.scope.async(Dispatchers.IO) { ProcessExits(store).collect() }

    override fun startup(): Startup = start.value

    override fun markReady() = start.markReady()

    override suspend fun memory(): MemoryUse = withContext(Dispatchers.IO) {
        val system = ActivityManager.MemoryInfo()
        Crosstive.applicationContext.getSystemService(ActivityManager::class.java).getMemoryInfo(system)
        MemoryUse(
            usedBytes = Debug.getPss() * 1024.0,
            availableBytes = (system.availMem - system.threshold).coerceAtLeast(0).toDouble()
        )
    }

    override suspend fun reports(): List<DiagnosticReport> {
        exits.await()
        return withContext(Dispatchers.IO) { store.all().map { it.report } }
    }

    override suspend fun remove(ids: List<String>) = withContext(Dispatchers.IO) { store.remove(ids) }
}
