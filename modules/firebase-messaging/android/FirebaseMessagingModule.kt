package io.github.hyodotdev.crosstive.firebasemessaging

import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.tasks.Task
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/** The Kotlin implementation of the FirebaseMessaging module. */
class FirebaseMessagingModule : FirebaseMessagingSpec {
    private val context get() = Crosstive.applicationContext

    /** Calls run one after the other, so that the last word of `register` and `unregister` counts. */
    private val turn = Mutex()

    override suspend fun register(): String = turn.withLock {
        val messaging = messaging()
        // Firebase hands the ID only to the service, which may run before the task completes.
        coroutineScope {
            val reported = async(start = CoroutineStart.UNDISPATCHED) { Received.registrations.first() }
            messaging.register().answer()
            val id = withTimeoutOrNull(REPORT_TIMEOUT_MS) { reported.await() }?.installationId
                ?: throw FirebaseMessagingError.Network()
            // Firebase may now refresh the registration at later starts by itself.
            messaging.isAutoInitEnabled = true
            id
        }
    }

    override suspend fun unregister(): Unit = turn.withLock {
        val messaging = messaging()
        // Otherwise Firebase registers again by itself at the next start.
        val autoInit = messaging.isAutoInitEnabled
        messaging.isAutoInitEnabled = false
        try {
            messaging.unregister().answer()
        } catch (error: Throwable) {
            // Still registered, so Firebase keeps refreshing it as before.
            messaging.isAutoInitEnabled = autoInit
            throw error
        }
    }

    // Firebase registers the app before it changes a topic.
    override suspend fun subscribe(topic: String) = change(topic) { subscribeToTopic(topic) }

    override suspend fun unsubscribe(topic: String) = change(topic) { unsubscribeFromTopic(topic) }

    /** Without a network Firebase keeps the change and answers only once it is made. */
    private suspend fun change(topic: String, request: FirebaseMessaging.() -> Task<Void>) {
        if (!TOPIC.matches(topic)) {
            throw FirebaseMessagingError.InvalidInput(
                "`$topic` is not a topic; use letters, digits, and `-_.~%`."
            )
        }
        turn.withLock {
            val task = messaging().request()
            withTimeoutOrNull(REPORT_TIMEOUT_MS) {
                task.answer()
                true
            } ?: throw FirebaseMessagingError.Network()
        }
    }

    override fun registered(): Flow<FirebaseRegistration> = Received.registrations

    override fun received(): Flow<RemoteMessage> = Received.messages.flow

    /** Firebase reads its app from the `android.values` the app sets, before any module runs. */
    private fun messaging(): FirebaseMessaging {
        val options = FirebaseApp.getApps(context).firstOrNull { it.name == FirebaseApp.DEFAULT_APP_NAME }
            ?.options ?: throw FirebaseMessagingError.NotConfigured()
        // Firebase accepts blank values until it calls its server.
        if (listOf<String?>(options.apiKey, options.projectId).any { it.isNullOrBlank() }) {
            throw FirebaseMessagingError.NotConfigured()
        }
        val services = GoogleApiAvailability.getInstance()
        val status = services.isGooglePlayServicesAvailable(context)
        if (status != ConnectionResult.SUCCESS) {
            throw FirebaseMessagingError.Unavailable(services.getErrorString(status))
        }
        return FirebaseMessaging.getInstance()
    }

    private suspend fun <T> Task<T>.answer(): T = suspendCancellableCoroutine { continuation ->
        addOnCompleteListener { task ->
            val error = task.exception
            when {
                error != null -> continuation.resumeWithException(
                    if (isOnline()) {
                        FirebaseMessagingError.Failed(error.message ?: error.toString())
                    } else {
                        FirebaseMessagingError.Network()
                    }
                )

                task.isCanceled -> continuation.resumeWithException(
                    FirebaseMessagingError.Failed("Firebase cancelled the request.")
                )

                else -> continuation.resume(task.result)
            }
        }
    }

    private fun isOnline(): Boolean {
        val manager = context.getSystemService(ConnectivityManager::class.java)
        return manager.getNetworkCapabilities(manager.activeNetwork)
            ?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    }

    private companion object {
        const val REPORT_TIMEOUT_MS = 30_000L
        val TOPIC = Regex("[A-Za-z0-9_.~%-]+")
    }
}
