package io.github.hyodotdev.crosstive.firebasemessaging

import android.os.PowerManager
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage as FirebaseRemoteMessage
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull

/** Receives what Firebase hands the app; Android starts it, also without JavaScript. */
class MessagingService : FirebaseMessagingService() {
    override fun onRegistered(installationId: String) {
        Received.registrations.tryEmit(FirebaseRegistration(installationId))
    }

    override fun onMessageReceived(message: FirebaseRemoteMessage) {
        val notification = message.notification
        Received.messages.send(
            RemoteMessage(
                messageId = message.messageId,
                data = message.data,
                title = notification?.title,
                body = notification?.body,
                imageUri = notification?.imageUrl?.toString()
            )
        )
        if (Crosstive.currentActivity == null) handInBackground()
    }

    /**
     * Starts JavaScript for the message, and gives its listener
     * [HANDLING_MILLIS]. Firebase hands over the next message when this
     * returns, so it waits only until the listener has this one.
     */
    private fun handInBackground() = runBlocking {
        val delivered = CompletableDeferred<Unit>()
        Crosstive.scope.launch {
            val lock = getSystemService(PowerManager::class.java)
                .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "crosstive:message")
            lock.acquire(DELIVERY_MILLIS + HANDLING_MILLIS)
            try {
                Crosstive.withJavaScript {
                    withTimeoutOrNull(DELIVERY_MILLIS) { Received.messages.delivered() }
                    delivered.complete(Unit)
                    delay(HANDLING_MILLIS)
                }
            } finally {
                delivered.complete(Unit)
                if (lock.isHeld) lock.release()
            }
        }
        // A start of JavaScript that never ends must not hold up the messages after this one.
        withTimeoutOrNull(DELIVERY_MILLIS) { delivered.await() }
    }

    private companion object {
        /** Firebase gives a message 20 seconds. */
        const val DELIVERY_MILLIS = 15_000L
        const val HANDLING_MILLIS = 10_000L
    }
}

/** Hands what the service receives to the module's listeners. */
internal object Received {
    val registrations = MutableSharedFlow<FirebaseRegistration>(extraBufferCapacity = 16)

    /** The message that started JavaScript waits for its listener. */
    val messages = Broadcast<RemoteMessage>(waits = true)
}
