package io.github.hyodotdev.crosstive.firebasemessaging

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage as FirebaseRemoteMessage
import kotlinx.coroutines.flow.MutableSharedFlow

/** Receives what Firebase hands the app; Android starts it, also without JavaScript. */
class MessagingService : FirebaseMessagingService() {
    override fun onRegistered(installationId: String) {
        Received.registrations.tryEmit(FirebaseRegistration(installationId))
    }

    override fun onMessageReceived(message: FirebaseRemoteMessage) {
        val notification = message.notification
        Received.messages.tryEmit(
            RemoteMessage(
                messageId = message.messageId,
                data = message.data,
                title = notification?.title,
                body = notification?.body,
                imageUri = notification?.imageUrl?.toString()
            )
        )
    }
}

/** Hands what the service receives to the module's listeners; nobody listening drops it. */
internal object Received {
    val registrations = MutableSharedFlow<FirebaseRegistration>(extraBufferCapacity = 16)
    val messages = MutableSharedFlow<RemoteMessage>(extraBufferCapacity = 64)
}
