package io.github.hyodotdev.crosstive.nfc

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Nfc module. */
class NfcModule : NfcSpec {
    private val adapter: NfcAdapter? get() = NfcAdapter.getDefaultAdapter(Crosstive.applicationContext)
    private var reader: Reader? = null

    override suspend fun state(): NfcState = when (adapter?.isEnabled) {
        true -> NfcState.ON
        false -> NfcState.OFF
        null -> NfcState.UNAVAILABLE
    }

    override fun openSettingsAndroid() {
        val intent = Intent(Settings.ACTION_NFC_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            Crosstive.applicationContext.startActivity(intent)
        } catch (error: ActivityNotFoundException) {
            throw NfcError.Unavailable()
        }
    }

    override suspend fun read(options: NfcOptions?): NfcTag? = use { it.open() }

    override suspend fun write(records: List<NewRecord>, options: WriteOptions?): NfcTag? {
        val message = messageOf(records)
        return use { reader ->
            reader.open()?.also { reader.write(message, options?.locks == true) }
        }
    }

    override suspend fun open(options: NfcOptions?): NfcTag? {
        val reader = begin()
        try {
            // Without a tag, `close` ended the wait and let go of the reader.
            return reader.open()
        } catch (error: Throwable) {
            end(reader)
            throw error
        }
    }

    override suspend fun send(command: ByteArray): ByteArray {
        val reader = synchronized(this) { reader } ?: throw NfcError.NotOpen()
        return reader.send(command)
    }

    override suspend fun close(options: CloseOptions?) {
        synchronized(this) { reader }?.let(::end)
    }

    override fun javaScriptStopped() {
        synchronized(this) { reader }?.let(::end)
    }

    /** Does [work] with one tag, and lets go of it after. */
    private suspend fun use(work: suspend (Reader) -> NfcTag?): NfcTag? {
        val reader = begin()
        try {
            return work(reader)
        } finally {
            end(reader)
        }
    }

    private fun begin(): Reader = synchronized(this) {
        val adapter = adapter ?: throw NfcError.Unavailable()
        if (!adapter.isEnabled) throw NfcError.Off()
        if (reader != null) throw NfcError.Busy()
        val activity = Crosstive.currentActivity ?: throw NfcError.Busy()
        Reader(adapter, activity).also {
            reader = it
            it.begin()
        }
    }

    private fun end(old: Reader) {
        synchronized(this) {
            if (reader !== old) return
            reader = null
            old.end()
        }
        old.close()
    }
}

/**
 * The wait for a tag and the tag that came. While it lasts, Android opens no other app for a tag.
 * Reader mode belongs to the activity and not to one wait, so the main thread turns it on and off,
 * in the order of `begin` and `end`.
 */
private class Reader(private val adapter: NfcAdapter, private val activity: Activity) :
    NfcAdapter.ReaderCallback {
    /** The tag that came, or `null` when `close` ended the wait. */
    private val found = CompletableDeferred<TagContent?>()

    @Volatile
    private var content: TagContent? = null

    /** The tag at the phone, which is a new one for Android when it comes back. */
    @Volatile
    private var near: Tag? = null

    private val destroyed = LifecycleEventObserver { _, event ->
        if (event == Lifecycle.Event.ON_DESTROY) {
            found.completeExceptionally(NfcError.Failed("Android closed the app's screen."))
        }
    }

    /** Android goes on waiting without a word when the user turns NFC off. */
    private val switch = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            val state = intent.getIntExtra(NfcAdapter.EXTRA_ADAPTER_STATE, NfcAdapter.STATE_ON)
            if (state == NfcAdapter.STATE_TURNING_OFF || state == NfcAdapter.STATE_OFF) {
                found.completeExceptionally(NfcError.Off())
            }
        }
    }

    fun begin() {
        main.post {
            // Off and on again, or Android would not tell of a tag that is still there.
            current?.turnOff()
            turnOn()
        }
    }

    fun end() {
        // The next call may want the same tag. After that, Android leaves it alone until it is gone.
        val delay = if (near == null) 0 else NEXT_CALL_MILLIS
        main.postDelayed({
            if (current !== this) return@postDelayed
            near?.let { adapter.ignore(it, GONE_MILLIS, null, null) }
            turnOff()
        }, delay)
    }

    private fun turnOn() {
        if (activity.isDestroyed) {
            found.completeExceptionally(NfcError.Busy())
            return
        }
        val every = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or
            NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_NFC_V
        // Checks less often whether the tag is still there, which some tags take for a restart.
        val extras = Bundle().apply { putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 1000) }
        try {
            adapter.enableReaderMode(activity, this, every, extras)
            current = this
            // Reader mode ends with the activity, and no tag would come any more.
            (activity as? LifecycleOwner)?.lifecycle?.addObserver(destroyed)
            val filter = IntentFilter(NfcAdapter.ACTION_ADAPTER_STATE_CHANGED)
            // The NFC service is an app of its own, which `RECEIVER_NOT_EXPORTED` leaves out.
            ContextCompat.registerReceiver(
                Crosstive.applicationContext,
                switch,
                filter,
                ContextCompat.RECEIVER_EXPORTED
            )
        } catch (_: UnsupportedOperationException) {
            // The device has NFC only to pay.
            found.completeExceptionally(NfcError.Unavailable())
        }
    }

    private fun turnOff() {
        if (current !== this) return
        current = null
        (activity as? LifecycleOwner)?.lifecycle?.removeObserver(destroyed)
        Crosstive.applicationContext.unregisterReceiver(switch)
        if (!activity.isDestroyed) adapter.disableReaderMode(activity)
    }

    override fun onTagDiscovered(tag: Tag) {
        near = tag
        if (content == null) content = TagContent(tag).also(found::complete)
    }

    suspend fun open(): NfcTag? = found.await()?.let { tag -> withContext(Dispatchers.IO) { tag.describe() } }

    suspend fun write(message: android.nfc.NdefMessage, locks: Boolean) =
        found.await()?.let { tag -> withContext(Dispatchers.IO) { tag.write(message, locks) } }

    suspend fun send(command: ByteArray): ByteArray =
        found.await()?.let { tag -> withContext(Dispatchers.IO) { tag.send(command) } }
            ?: throw NfcError.NotOpen()

    fun close() {
        found.complete(null)
        content?.close()
    }

    private companion object {
        val main = Handler(Looper.getMainLooper())

        /** The one that turned reader mode on. Used on the main thread only. */
        var current: Reader? = null

        /** How long a tag may stay for the next call. */
        const val NEXT_CALL_MILLIS = 2000L

        /** How long a tag must be away before it is a new one. */
        const val GONE_MILLIS = 1000
    }
}
