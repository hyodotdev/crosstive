package io.github.hyodotdev.crosstive.speechrecognition

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.speech.RecognitionSupport
import android.speech.RecognitionSupportCallback
import android.speech.SpeechRecognizer
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.CallOrder
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import io.github.hyodotdev.crosstive.Stops
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** The Kotlin implementation of the SpeechRecognition module. */
class SpeechRecognitionModule : SpeechRecognitionSpec {
    private val context get() = Crosstive.applicationContext
    private val text = Broadcast<String>()

    /** What listens now. Used on the main thread only. */
    private var current: Listening? = null

    /** The calls of [stop], for a [listen] that still begins. */
    private val stops = Stops()

    override suspend fun isAvailable(): Boolean = SpeechRecognizer.isRecognitionAvailable(context)

    override suspend fun languages(): List<String> = withContext(Dispatchers.Main) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            !isAvailable()
        ) {
            return@withContext emptyList()
        }
        val recognizer = SpeechRecognizer.createSpeechRecognizer(context)
        try {
            // Some recognizers answer twice, first with an error or with nothing.
            val found = CompletableDeferred<List<String>>()
            val answer = object : RecognitionSupportCallback {
                override fun onSupportResult(support: RecognitionSupport) {
                    val all = support.onlineLanguages + support.supportedOnDeviceLanguages +
                        support.installedOnDeviceLanguages
                    if (all.isNotEmpty()) found.complete(all.distinct().sorted())
                }

                override fun onError(error: Int) = Unit
            }
            recognizer.checkRecognitionSupport(null.toIntent(), context.mainExecutor, answer)
            withTimeoutOrNull(LOCALES_TIMEOUT_MS) { found.await() }.orEmpty()
        } finally {
            recognizer.destroy()
        }
    }

    override suspend fun requestPermission(): SpeechRecognitionPermission {
        if (permission() != SpeechRecognitionPermission.GRANTED) {
            if (!Crosstive.canAskPermissions) throw SpeechRecognitionError.Busy()
            Crosstive.requestPermissions(Manifest.permission.RECORD_AUDIO)
        }
        return permission()
    }

    override suspend fun permission(): SpeechRecognitionPermission =
        when (Crosstive.permissionAccess(Manifest.permission.RECORD_AUDIO)) {
            PermissionAccess.GRANTED -> SpeechRecognitionPermission.GRANTED
            PermissionAccess.DENIED -> SpeechRecognitionPermission.DENIED
            PermissionAccess.NOT_ASKED -> SpeechRecognitionPermission.NOT_ASKED
        }

    override suspend fun listen(options: ListenOptions?): String {
        val call = CallOrder.current()
        return withContext(Dispatchers.Main) { listen(options, call) }
    }

    /** Does not begin when [stop] came after [call]. */
    private suspend fun listen(options: ListenOptions?, call: Long): String {
        if (current != null || Crosstive.currentActivity == null) throw SpeechRecognitionError.Busy()
        if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            throw SpeechRecognitionError.PermissionDenied()
        }
        if (!isAvailable()) {
            throw SpeechRecognitionError.Unavailable()
        }
        if (stops.cameAfter(call)) return ""
        val listening = Listening(context, options, call, text::send)
        current = listening
        return try {
            listening.run().also { text.delivered() }
        } finally {
            current = null
        }
    }

    override fun stop() {
        val stop = stops.add()
        // Not one that began since.
        Crosstive.scope.launch(Dispatchers.Main) { current?.takeIf { it.call < stop }?.stop() }
    }

    override fun heard(): Flow<String> = text.flow

    override fun javaScriptStopped() {
        stops.add()
        Crosstive.scope.launch(Dispatchers.Main) { current?.cancel() }
    }

    private companion object {
        const val LOCALES_TIMEOUT_MS = 3_000L
    }
}
