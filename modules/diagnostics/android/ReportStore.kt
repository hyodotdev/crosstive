package io.github.hyodotdev.crosstive.diagnostics

import android.content.Context
import android.util.Log
import androidx.core.content.pm.PackageInfoCompat
import java.io.File
import java.io.IOException
import java.util.UUID
import org.json.JSONException
import org.json.JSONObject

/** A report as it is stored. */
internal class StoredReport(
    val kind: DiagnosticKind,
    val at: Long,
    val version: String?,
    val message: String?,
    val stack: String?,
    /** The process that [CrashWatcher] saw crash, or 0 for a report of the system. */
    val pid: Int = 0,
    val id: String = UUID.randomUUID().toString()
) {
    val report get() = DiagnosticReport(id, kind, at.toDouble(), version, message, null, stack)
}

/** Keeps the reports, one file each, until the app removes them. */
internal class ReportStore(private val context: Context) {
    private val directory = File(context.noBackupFilesDir, "crosstive-diagnostics")

    /** The version of the app that runs now. */
    val version: String? = context.packageManager.getPackageInfo(context.packageName, 0).let {
        it.versionName ?: PackageInfoCompat.getLongVersionCode(it).toString()
    }

    @Synchronized
    fun add(report: StoredReport) {
        val json = JSONObject()
            .put("kind", report.kind.name)
            .put("at", report.at)
            .putOpt("version", report.version)
            .putOpt("message", report.message)
            .putOpt("stack", report.stack?.take(STACK_LIMIT))
            .put("pid", report.pid)
        try {
            directory.mkdirs()
            // Of a process that ended while it wrote one.
            directory.listFiles { file -> file.extension == "part" }?.forEach(File::delete)
            // Renamed when complete, since the process may be ending.
            val part = File(directory, "${report.id}.part")
            part.writeText(json.toString())
            part.renameTo(file(report.id))
        } catch (error: IOException) {
            Log.w("Crosstive", "Could not store a diagnostic report", error)
        }
        all().dropLast(LIMIT).forEach { file(it.id).delete() }
    }

    /** The oldest first. */
    @Synchronized
    fun all(): List<StoredReport> = directory.listFiles { file -> file.extension == "json" }.orEmpty()
        .mapNotNull(::read)
        .sortedBy { it.at }

    @Synchronized
    fun remove(ids: List<String>) {
        // An ID comes from JavaScript, and must not name another place.
        ids.filter { ID.matches(it) }.forEach { file(it).delete() }
    }

    private fun file(id: String) = File(directory, "$id.json")

    private fun read(file: File): StoredReport? = try {
        val json = JSONObject(file.readText())
        StoredReport(
            DiagnosticKind.valueOf(json.getString("kind")),
            json.getLong("at"),
            json.text("version"),
            json.text("message"),
            json.text("stack"),
            json.optInt("pid"),
            file.nameWithoutExtension
        )
    } catch (_: IOException) {
        null
    } catch (_: JSONException) {
        null
    } catch (_: IllegalArgumentException) {
        // A kind that this version does not know.
        null
    }

    private fun JSONObject.text(name: String) = if (has(name)) getString(name) else null

    private companion object {
        /** An app that never asks must not fill the device. */
        const val LIMIT = 50

        /** The text of a freeze lists every thread; the main one comes first. */
        const val STACK_LIMIT = 256 * 1024
        val ID = Regex("[0-9a-f-]{36}")
    }
}
