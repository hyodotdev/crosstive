package io.github.hyodotdev.crosstive.diagnostics

import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import android.util.Log
import androidx.annotation.RequiresApi
import androidx.core.content.edit
import io.github.hyodotdev.crosstive.Crosstive
import java.io.IOException
import kotlin.math.abs

/** What Android tells about how earlier processes of the app ended, from Android 11 on. */
internal class ProcessExits(private val store: ReportStore) {
    private val context = Crosstive.applicationContext
    private val seen = context.getSharedPreferences("crosstive-diagnostics", Context.MODE_PRIVATE)

    /** Stores what is new since the last start. */
    fun collect() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
        val exits = context.getSystemService(ActivityManager::class.java)
            .getHistoricalProcessExitReasons(null, 0, 0)
        val last = seen.getLong(LAST, 0)
        val updated = context.packageManager.getPackageInfo(context.packageName, 0).lastUpdateTime
        for (exit in exits.filter { it.timestamp > last }) {
            // The version that ran before an update is the one of the last start.
            val version = if (exit.timestamp >= updated) store.version else seen.getString(VERSION, null)
            report(exit, version)?.let(store::add)
        }
        seen.edit {
            putLong(LAST, exits.maxOfOrNull { it.timestamp } ?: last)
            putString(VERSION, store.version)
        }
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private fun report(exit: ApplicationExitInfo, version: String?): StoredReport? {
        val kind = when (exit.reason) {
            ApplicationExitInfo.REASON_CRASH -> DiagnosticKind.CRASH.takeUnless { isStored(exit) }

            ApplicationExitInfo.REASON_CRASH_NATIVE -> DiagnosticKind.CRASH

            ApplicationExitInfo.REASON_ANR -> DiagnosticKind.HANG

            REASON_MEMORY_LIMITER -> DiagnosticKind.MEMORY

            // Android ends apps in the background all the time, which is no problem of the app.
            ApplicationExitInfo.REASON_LOW_MEMORY ->
                DiagnosticKind.MEMORY.takeIf { exit.importance <= RunningAppProcessInfo.IMPORTANCE_VISIBLE }

            ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE, REASON_ANOMALY -> DiagnosticKind.RESOURCES

            ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> DiagnosticKind.SLOW_START

            else -> null
        } ?: return null
        val trace = try {
            exit.traceInputStream?.use { it.readBytes() }
        } catch (error: IOException) {
            Log.w("Crosstive", "Could not read why the app ended", error)
            null
        }
        if (exit.reason == ApplicationExitInfo.REASON_CRASH_NATIVE) {
            val tombstone = trace?.let(Tombstone::read)
            return StoredReport(
                kind,
                exit.timestamp,
                version,
                tombstone?.message ?: exit.description,
                tombstone?.stack
            )
        }
        return StoredReport(kind, exit.timestamp, version, exit.description, trace?.decodeToString())
    }

    /** Whether [CrashWatcher] saw this crash, and knows more about it. */
    private fun isStored(exit: ApplicationExitInfo) =
        store.all().any { it.kind == DiagnosticKind.CRASH && abs(it.at - exit.timestamp) < SAME_CRASH }

    private companion object {
        // Android 37.2 has them; the SDK the app is built with does not name them.
        const val REASON_MEMORY_LIMITER = 17
        const val REASON_ANOMALY = 18

        const val LAST = "last"
        const val VERSION = "version"

        /** The system notes the end of the process after the user closed its message. */
        const val SAME_CRASH = 30_000L
    }
}
