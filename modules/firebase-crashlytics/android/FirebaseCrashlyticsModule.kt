package io.github.hyodotdev.crosstive.firebasecrashlytics

import android.os.Handler
import android.os.Looper
import com.google.android.gms.tasks.Task
import com.google.firebase.FirebaseApp
import com.google.firebase.crashlytics.CustomKeysAndValues
import com.google.firebase.crashlytics.FirebaseCrashlytics
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * The Kotlin implementation of the FirebaseCrashlytics module. Firebase starts Crashlytics with the
 * app's process, from the `android.values` the app sets.
 */
class FirebaseCrashlyticsModule : FirebaseCrashlyticsSpec {
    /** Crashlytics answers whether reports wait only to the first question of a run. */
    private var unsentReports: Task<Boolean>? = null

    /** Whether the app sent or deleted the waiting reports in this run. */
    @Volatile private var reportsHandled = false

    override suspend fun recordError(error: ReportedError) {
        val crashlytics = crashlytics()
        val exception = JavaScriptError(error.name, error.message, javaScriptFrames(error.stack.orEmpty()))
        when (error.fatal) {
            // Android records no fatal error through public API, so the report carries a key.
            true -> crashlytics.recordException(
                exception,
                CustomKeysAndValues.Builder().putBoolean("fatal", true).build()
            )

            else -> crashlytics.recordException(exception)
        }
    }

    override fun log(message: String) {
        if (configured()) FirebaseCrashlytics.getInstance().log(message)
    }

    override suspend fun setUserId(id: String?) {
        crashlytics().setUserId(id.orEmpty())
    }

    override suspend fun setAttributes(attributes: Map<String, String>) {
        val keys = CustomKeysAndValues.Builder()
        for ((key, value) in attributes) keys.putString(key, value)
        crashlytics().setCustomKeys(keys.build())
    }

    override suspend fun setCollectionEnabled(enabled: Boolean) {
        crashlytics().setCrashlyticsCollectionEnabled(enabled)
    }

    override suspend fun isCollectionEnabled(): Boolean = crashlytics().isCrashlyticsCollectionEnabled

    override suspend fun didCrashLastRun(): Boolean = crashlytics().didCrashOnPreviousExecution()

    override suspend fun hasUnsentReports(): Boolean {
        val crashlytics = crashlytics()
        val check = synchronized(this) {
            if (reportsHandled) return false
            unsentReports ?: crashlytics.checkForUnsentReports().also { unsentReports = it }
        }
        return check.answer() && !reportsHandled
    }

    override suspend fun sendUnsentReports() {
        crashlytics().sendUnsentReports()
        reportsHandled = true
    }

    override suspend fun removeUnsentReports() {
        crashlytics().deleteUnsentReports()
        reportsHandled = true
    }

    override fun crash() {
        Handler(Looper.getMainLooper()).post {
            throw RuntimeException("FirebaseCrashlytics.crash() ended the app to test crash reporting.")
        }
    }

    private fun crashlytics(): FirebaseCrashlytics {
        if (!configured()) throw FirebaseCrashlyticsError.NotConfigured()
        return FirebaseCrashlytics.getInstance()
    }

    /** Whether Firebase built its app from the values the app sets. */
    private fun configured(): Boolean {
        val options = FirebaseApp.getApps(Crosstive.applicationContext)
            .firstOrNull { it.name == FirebaseApp.DEFAULT_APP_NAME }?.options ?: return false
        // Firebase accepts blank values until it calls its server.
        return listOf<String?>(options.apiKey, options.projectId).none { it.isNullOrBlank() }
    }

    private suspend fun <T> Task<T>.answer(): T = suspendCancellableCoroutine { continuation ->
        addOnCompleteListener { task ->
            val error = task.exception
            when {
                error != null -> continuation.resumeWithException(
                    FirebaseCrashlyticsError.Failed(error.message ?: error.toString())
                )

                task.isCanceled -> continuation.resumeWithException(
                    FirebaseCrashlyticsError.Failed("Crashlytics cancelled the request.")
                )

                else -> continuation.resume(task.result)
            }
        }
    }
}

/** A JavaScript error whose stack trace is the JavaScript frames. */
internal class JavaScriptError(name: String, message: String, frames: List<JavaScriptFrame>) :
    Exception(listOf(name, message).filter { it.isNotEmpty() }.joinToString(": ")) {
    init {
        stackTrace = frames.map { StackTraceElement("JavaScript", it.symbol, it.file, it.line ?: -1) }
            .toTypedArray()
    }

    // The Kotlin code that reports the error is not where it happened.
    override fun fillInStackTrace(): Throwable = this
}
