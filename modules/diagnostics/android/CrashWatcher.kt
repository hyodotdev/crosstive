package io.github.hyodotdev.crosstive.diagnostics

import android.os.Process

/**
 * Stores the exception that ends the app. Android tells later that the app crashed, but not with
 * which exception. An error of JavaScript that nobody caught ends a release build this way too.
 */
internal class CrashWatcher(private val store: ReportStore) {
    fun begin() {
        val next = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            // Whatever goes wrong here must not hide the crash from the next handler.
            runCatching {
                store.add(
                    StoredReport(
                        DiagnosticKind.CRASH,
                        System.currentTimeMillis(),
                        store.version,
                        "${error.javaClass.name}: ${error.message}",
                        error.stackTraceToString(),
                        Process.myPid()
                    )
                )
            }
            next?.uncaughtException(thread, error)
        }
    }
}
