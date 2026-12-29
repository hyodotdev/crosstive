package io.github.hyodotdev.crosstive.firebaseremoteconfig

import android.util.Log
import com.google.android.gms.tasks.Task
import com.google.firebase.FirebaseApp
import com.google.firebase.remoteconfig.ConfigUpdate as FirebaseUpdate
import com.google.firebase.remoteconfig.ConfigUpdateListener
import com.google.firebase.remoteconfig.FirebaseRemoteConfig
import com.google.firebase.remoteconfig.FirebaseRemoteConfigException
import com.google.firebase.remoteconfig.FirebaseRemoteConfigFetchThrottledException
import io.github.hyodotdev.crosstive.Crosstive
import java.io.IOException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.suspendCancellableCoroutine

/**
 * The Kotlin implementation of the FirebaseRemoteConfig module. Firebase starts with the app's
 * process, from the `android.values` the app sets.
 */
class FirebaseRemoteConfigModule : FirebaseRemoteConfigSpec {
    override fun text(key: String): String? = config()?.getValue(key)
        ?.takeIf { it.source != FirebaseRemoteConfig.VALUE_SOURCE_STATIC }
        ?.asString()

    // Kotlin also reads words such as `NaN` and `1f`, which iOS does not.
    override fun number(key: String): Double? = text(key)?.trim()?.takeIf(NUMBER::matches)?.toDoubleOrNull()

    override fun boolean(key: String): Boolean? = when (text(key)?.lowercase()) {
        "true", "1", "yes", "y", "t", "on" -> true
        "false", "0", "no", "n", "f", "off" -> false
        else -> null
    }

    override fun all(): Map<String, String> = config()?.all.orEmpty().mapValues { it.value.asString() }

    override suspend fun refresh(maxAgeMs: Double?): Boolean {
        fetch(maxAgeMs)
        return activate()
    }

    override suspend fun fetch(maxAgeMs: Double?) {
        configured().fetch(((maxAgeMs ?: HALF_DAY) / 1000).toLong()).answer()
    }

    override suspend fun activate(): Boolean = configured().activate().answer()

    override fun updated(): Flow<ConfigUpdate> = callbackFlow {
        val registration = config()?.addOnConfigUpdateListener(
            object : ConfigUpdateListener {
                override fun onUpdate(update: FirebaseUpdate) {
                    trySend(ConfigUpdate(update.updatedKeys.sorted()))
                }

                override fun onError(error: FirebaseRemoteConfigException) {
                    Log.w("Crosstive", "Hears no new config", error)
                }
            }
        )
        awaitClose { registration?.remove() }
    }

    private fun configured() = config() ?: throw FirebaseRemoteConfigError.NotConfigured()

    private fun config(): FirebaseRemoteConfig? {
        val options = FirebaseApp.getApps(Crosstive.applicationContext)
            .firstOrNull { it.name == FirebaseApp.DEFAULT_APP_NAME }?.options ?: return null
        // Firebase accepts blank values until it calls its server.
        val isComplete = listOf<String?>(options.apiKey, options.projectId).none { it.isNullOrBlank() }
        return if (isComplete) FirebaseRemoteConfig.getInstance() else null
    }

    private suspend fun <T> Task<T>.answer(): T = suspendCancellableCoroutine { continuation ->
        addOnCompleteListener { task ->
            val error = task.exception
            when {
                error != null -> continuation.resumeWithException(reason(error))

                task.isCanceled -> continuation.resumeWithException(
                    FirebaseRemoteConfigError.Failed("Firebase cancelled the request.")
                )

                else -> continuation.resume(task.result)
            }
        }
    }

    private fun reason(error: Exception): FirebaseRemoteConfigError {
        if (error is FirebaseRemoteConfigFetchThrottledException) {
            return FirebaseRemoteConfigError.RateLimited(error.throttleEndTimeMillis.toDouble())
        }
        // Firebase puts the system's error below its own.
        val network = generateSequence<Throwable>(error) { it.cause }.firstOrNull { it is IOException }
        return if (network != null) {
            FirebaseRemoteConfigError.Network(network.message ?: network.toString())
        } else {
            FirebaseRemoteConfigError.Failed(error.message ?: error.toString())
        }
    }

    private companion object {
        const val HALF_DAY = 12.0 * 60 * 60 * 1000
        val NUMBER = Regex("""[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?""")
    }
}
