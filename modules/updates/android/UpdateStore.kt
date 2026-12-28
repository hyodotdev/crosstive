package io.github.hyodotdev.crosstive.updates

import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.content.res.Resources
import android.os.Build
import android.util.AtomicFile
import android.util.Base64
import android.util.Log
import android.util.TypedValue
import androidx.core.content.pm.PackageInfoCompat
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.io.InputStream
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/** What `updates` in `crosstive.json` says, from the app's manifest. */
internal class UpdateSettings(values: JSONObject) {
    val url: String = values.getString("url").trimEnd('/')
    val publicKey: ByteArray = Base64.decode(values.getString("publicKey"), Base64.DEFAULT)
    val channel: String = values.getString("channel")
    val runtime: String = values.getString("runtime")
    val isAutomatic = values.optBoolean("automatic", true)

    companion object {
        private const val META_DATA = "io.github.hyodotdev.crosstive.updates"

        fun read(): UpdateSettings? {
            val app = Crosstive.applicationContext
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                val flags = PackageManager.ApplicationInfoFlags.of(PackageManager.GET_META_DATA.toLong())
                app.packageManager.getApplicationInfo(app.packageName, flags)
            } else {
                @Suppress("DEPRECATION")
                app.packageManager.getApplicationInfo(app.packageName, PackageManager.GET_META_DATA)
            }
            return info.metaData?.getString(META_DATA)?.let { UpdateSettings(JSONObject(it)) }
        }
    }
}

/** The signed [text] of an update. */
internal class Manifest(val text: String) {
    class File(val path: String, val sha256: String, val size: Long)

    private val values = JSONObject(text)
    val id: String = values.getString("id")
    val created: Double = values.getDouble("created")
    val platform: String = values.getString("platform")
    val runtime: String = values.getString("runtime")
    val channel: String = values.getString("channel")
    private val build: String = values.getString("build")
    val message: String? = values.optionalString("message")

    /** The path of the JavaScript in [files]. Missing in one that goes back to the app's own. */
    val bundle: String? = values.optionalString("bundle")
    val files: List<File> = values.getJSONArray("files").let { files ->
        List(files.length()) { index ->
            val file = files.getJSONObject(index)
            File(file.getString("path"), file.getString("sha256"), file.getLong("size"))
        }
    }

    /** Whether it was made before the store version that is installed, which has newer JavaScript. */
    val isOlderThanApp: Boolean
        get() {
            val app = Crosstive.applicationContext
            val own = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                app.packageManager.getPackageInfo(app.packageName, PackageManager.PackageInfoFlags.of(0))
            } else {
                app.packageManager.getPackageInfo(app.packageName, 0)
            }
            return build.toLong() < PackageInfoCompat.getLongVersionCode(own)
        }

    override fun equals(other: Any?) = other is Manifest && other.text == text

    override fun hashCode() = text.hashCode()
}

private fun JSONObject.optionalString(name: String) = if (isNull(name)) null else getString(name)

/**
 * The updates on the device, and which of them runs.
 *
 * An update is on trial until its first screen stayed for [TRIAL] milliseconds.
 * If the app ends during the trial, other than by the user leaving it, the next
 * start takes the update back.
 */
internal class UpdateStore(private val runtime: String) {
    private val directory = File(Crosstive.applicationContext.noBackupFilesDir, "crosstive-updates")
    private val file = AtomicFile(File(directory, "state.json"))

    /** When the newest update that was accepted was made. An older one is not taken again. */
    private var newest = 0.0
    private var chosen: Manifest? = null

    /** Runs from the next start, unless [goesBack]. */
    private var next: Manifest? = null

    /** The next start runs the JavaScript in the app. */
    private var goesBack = false

    /** The last one that passed its trial. */
    private var proven: Manifest? = null
    private var failed = listOf<String>()

    /** The channel the app chose in place of the one in `crosstive.json`. */
    @get:Synchronized
    var channel: String? = null
        private set

    /** How often the channel changed since the app started. */
    @get:Synchronized
    var turn = 0
        private set

    private var isOnTrial = false

    /** Whether this start could run updates. A debug build gets its JavaScript from Metro. */
    @get:Synchronized
    var canRun = false
        private set

    init {
        try {
            val state = JSONObject(file.readFully().decodeToString())
            newest = state.getDouble("newest")
            chosen = state.optionalString("running")?.let(::Manifest)
            next = state.optionalString("next")?.let(::Manifest)
            goesBack = state.getBoolean("goesBack")
            proven = state.optionalString("proven")?.let(::Manifest)
            failed = state.getJSONArray("failed").let { ids -> List(ids.length()) { ids.getString(it) } }
            channel = state.optionalString("channel")
            isOnTrial = state.getBoolean("isOnTrial")
            // Older versions of the module did not store the native code that `newest` counts for.
            val counted = state.optionalString("runtime") ?: (next ?: chosen ?: proven)?.runtime
            // What this native code has counts, however old it is.
            if (counted != null && counted != runtime) newest = 0.0
        } catch (_: IOException) {
            // Nothing was stored yet.
        } catch (error: JSONException) {
            Log.w("Crosstive", "The state of the updates is not readable", error)
        }
    }

    /**
     * The bundle to start with, or null for the one in the app. Called at every
     * start of JavaScript; [isVisible] tells that a screen waits for it.
     */
    @Synchronized
    fun choose(isVisible: Boolean): String? {
        // JavaScript that starts again in the same process did not end the app.
        if (isOnTrial && !canRun) {
            chosen?.let { failed = (failed + it.id).takeLast(20) }
            chosen = proven.takeIf { it != chosen }
        }
        canRun = true
        if (goesBack) {
            chosen = null
            // It went back on purpose, so nothing earlier returns.
            proven = null
        } else {
            next?.takeIf { it.id !in failed }?.let { chosen = it }
        }
        next = null
        goesBack = false
        // A store release has newer JavaScript, or other native code.
        chosen = chosen?.takeIf(::fits)
        proven = proven?.takeIf(::fits)
        isOnTrial = isVisible && chosen != null && chosen != proven
        save()
        val kept = listOfNotNull(chosen, proven).map { it.id }
        directory.listFiles { found -> found.isDirectory && !found.name.endsWith(PARTIAL) }
            ?.filter { it.name !in kept }
            ?.forEach { it.deleteRecursively() }
        return chosen?.let { bundleOf(it)?.path }
    }

    private fun fits(update: Manifest) =
        update.runtime == runtime && !update.isOlderThanApp && bundleOf(update) != null

    /** The running update passed its trial, or the user left the app before the trial ended. */
    @Synchronized
    fun endTrial(passed: Boolean) {
        if (!isOnTrial) return
        isOnTrial = false
        if (passed) proven = chosen
        save()
    }

    val running: Manifest?
        @Synchronized get() = if (canRun) chosen else null
    val failedId: String?
        @Synchronized get() = failed.lastOrNull()

    @Synchronized
    fun isDownloaded(update: Manifest) =
        if (update.bundle == null) goesBack && update.created == newest else update == next

    /** Whether [update] should run after what runs now. */
    @Synchronized
    fun wants(update: Manifest): Boolean = when {
        isDownloaded(update) -> true

        // Nothing to go back from.
        update.bundle == null && chosen == null && next == null -> false

        else -> update.created > newest && update.id !in failed && !update.isOlderThanApp
    }

    @Synchronized
    fun follow(channel: String?) {
        if (channel == this.channel) return
        this.channel = channel
        turn++
        // What the new channel has counts, however old it is.
        newest = 0.0
        proven = null
        next = null
        goesBack = true
        save()
    }

    /** Where the files of an update that is not complete are kept. */
    fun partial(update: Manifest) = File(directory, update.id + PARTIAL)

    /** The same file in the running update or in the app, which need not be downloaded. */
    fun copies(file: Manifest.File): Sequence<() -> InputStream?> = sequence {
        val own = running
        val same = own?.files?.find { it.sha256 == file.sha256 }
        if (own != null && same != null) yield { File(File(directory, own.id), same.path).inputStream() }
        yield { resource(file.path) }
    }

    /** The app's own copy of an image at [path], such as `drawable-xhdpi/logo.png`. */
    @SuppressLint("DiscouragedApi")
    private fun resource(path: String): InputStream? {
        val folder = path.substringBefore('/', "").split('-')
        val density = when (folder.getOrNull(1)) {
            "ldpi" -> 120
            "mdpi" -> 160
            "hdpi" -> 240
            "xhdpi" -> 320
            "xxhdpi" -> 480
            "xxxhdpi" -> 640
            else -> 0
        }
        val app = Crosstive.applicationContext
        val name = path.substringAfter('/').substringBeforeLast('.')
        val id = app.resources.getIdentifier(name, folder[0], app.packageName)
        if (id == 0) return null
        val value = TypedValue()
        return try {
            app.resources.getValueForDensity(id, density, value, false)
            app.assets.openNonAssetFd(value.assetCookie, value.string.toString()).createInputStream()
        } catch (_: Resources.NotFoundException) {
            null
        } catch (_: IOException) {
            // It is compressed in the app.
            null
        }
    }

    /** Makes a complete update the next to run, unless the channel changed after [turn]. */
    @Synchronized
    fun accept(update: Manifest, turn: Int): Boolean {
        if (turn != this.turn) return false
        if (update.bundle != null) {
            val place = File(directory, update.id)
            place.deleteRecursively()
            if (!partial(update).renameTo(place)) throw IOException("Could not store the update at $place.")
        }
        // Parts of updates that this one took over from.
        directory.listFiles { found -> found.name.endsWith(PARTIAL) }?.forEach { it.deleteRecursively() }
        goesBack = update.bundle == null
        next = update.takeIf { it.bundle != null }
        newest = update.created
        save()
        return true
    }

    private fun bundleOf(update: Manifest) = update.bundle
        ?.let { File(File(directory, update.id), it) }
        ?.takeIf { it.isFile }

    private fun save() {
        val state = JSONObject()
            .put("newest", newest)
            .put("runtime", runtime)
            .put("running", chosen?.text)
            .put("next", next?.text)
            .put("goesBack", goesBack)
            .put("proven", proven?.text)
            .put("failed", JSONArray(failed))
            .put("channel", channel)
            .put("isOnTrial", isOnTrial)
        try {
            directory.mkdirs()
            val stream = file.startWrite()
            try {
                stream.write(state.toString().encodeToByteArray())
                file.finishWrite(stream)
            } catch (error: IOException) {
                file.failWrite(stream)
                throw error
            }
        } catch (error: IOException) {
            Log.w("Crosstive", "Could not store the state of the updates", error)
        }
    }

    companion object {
        /** How long the first screen of an update must stay, in milliseconds. */
        const val TRIAL = 10_000L
        private const val PARTIAL = ".partial"
    }
}
