package io.github.hyodotdev.crosstive.updates

import android.content.pm.ApplicationInfo
import android.util.Log
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.JavaScriptBundle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Updates module. The app's process creates it before JavaScript starts. */
class UpdatesModule : UpdatesSpec {
    private val settings = UpdateSettings.read()
    private val store = UpdateStore(settings?.runtime.orEmpty())
    private val progressed = Broadcast<UpdateProgress>()
    private val ready = Broadcast<Update>()
    private val updater = settings?.let { settings ->
        Updater(settings, store) { received, total ->
            progressed.send(UpdateProgress(received.toDouble(), total.toDouble()))
        }
    }

    init {
        if (settings != null) {
            val start = StartWatcher(store) { if (settings.isAutomatic) getByItself() }
            JavaScriptBundle.chooser = start::choose
        }
    }

    override fun running(): RunningUpdate {
        val update = store.running
        val flags = Crosstive.applicationContext.applicationInfo.flags
        val source = when {
            update != null -> UpdateSource.UPDATE
            flags and ApplicationInfo.FLAG_DEBUGGABLE != 0 -> UpdateSource.DEVELOPMENT
            else -> UpdateSource.BUILT_IN
        }
        return RunningUpdate(
            source,
            update?.let { described(it, isDownloaded = true) },
            settings?.let { store.channel ?: it.channel },
            settings?.runtime,
            store.failedId
        )
    }

    override suspend fun check(): Update? =
        configured().newest()?.let { described(it, store.isDownloaded(it)) }

    override suspend fun download(): Update? {
        val (manifest, isNew) = configured().downloadNewest() ?: return null
        val update = described(manifest, isDownloaded = true)
        progressed.delivered()
        if (isNew) ready.send(update)
        return update
    }

    override suspend fun reload() = withContext(Dispatchers.Main) {
        // Not the end of a start that failed.
        store.endTrial(passed = false)
        JavaScriptBundle.reload()
    }

    override suspend fun setChannel(channel: String?) {
        configured()
        if (channel != null && !CHANNEL.matches(channel)) {
            throw UpdatesError.NotConfigured(
                "\"$channel\" is not a channel; use letters, digits, `-`, and `_`."
            )
        }
        store.follow(channel.takeIf { it != settings?.channel })
    }

    override fun progress(): Flow<UpdateProgress> = progressed.flow

    override fun downloaded(): Flow<Update> = ready.flow

    /** The app asks for no answer, so an error only goes to the log. It tries again later. */
    private fun getByItself() {
        Crosstive.scope.launch {
            try {
                download()
            } catch (error: UpdatesError) {
                Log.i("Crosstive", "Found no update", error)
            }
        }
    }

    private fun configured() = updater
        ?: throw UpdatesError.NotConfigured("Add `updates` to crosstive.json and build the app again.")

    private fun described(update: Manifest, isDownloaded: Boolean) = Update(
        update.id,
        update.created,
        update.message,
        update.files.sumOf { it.size }.toDouble(),
        update.bundle == null,
        isDownloaded
    )

    private companion object {
        val CHANNEL = Regex("[A-Za-z0-9_-]{1,64}")
    }
}
