package io.github.hyodotdev.crosstive.nfc

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Bundle
import android.provider.Settings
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
            throw NfcError.Unsupported()
        }
    }

    override suspend fun read(options: NfcOptions?): NfcTag = use { it.open() }

    override suspend fun write(records: List<NewRecord>, options: WriteOptions?): NfcTag {
        val message = messageOf(records)
        return use { reader ->
            reader.open().also { reader.write(message, options?.locks == true) }
        }
    }

    override suspend fun open(options: NfcOptions?): NfcTag {
        val reader = begin()
        try {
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
    private suspend fun use(work: suspend (Reader) -> NfcTag): NfcTag {
        val reader = begin()
        try {
            return work(reader)
        } finally {
            end(reader)
        }
    }

    private fun begin(): Reader = synchronized(this) {
        val adapter = adapter ?: throw NfcError.Unsupported()
        if (!adapter.isEnabled) throw NfcError.Off()
        if (reader != null) throw NfcError.Busy()
        val activity = Crosstive.currentActivity ?: throw NfcError.Failed("The app is not on the screen.")
        Reader(adapter, activity).also { reader = it }
    }

    private fun end(old: Reader) {
        synchronized(this) { if (reader === old) reader = null }
        old.close()
    }
}

/** The wait for a tag and the tag that came. While it lasts, Android opens no other app for a tag. */
private class Reader(private val adapter: NfcAdapter, private val activity: Activity) :
    NfcAdapter.ReaderCallback {
    private val found = CompletableDeferred<TagContent>()

    init {
        val every = NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NFC_B or
            NfcAdapter.FLAG_READER_NFC_F or NfcAdapter.FLAG_READER_NFC_V
        // Checks less often whether the tag is still there, which some tags take for a restart.
        val extras = Bundle().apply { putInt(NfcAdapter.EXTRA_READER_PRESENCE_CHECK_DELAY, 1000) }
        adapter.enableReaderMode(activity, this, every, extras)
    }

    override fun onTagDiscovered(tag: Tag) {
        found.complete(TagContent(tag))
    }

    suspend fun open(): NfcTag = found.await().let { tag -> withContext(Dispatchers.IO) { tag.describe() } }

    suspend fun write(message: android.nfc.NdefMessage, locks: Boolean) =
        found.await().let { tag -> withContext(Dispatchers.IO) { tag.write(message, locks) } }

    suspend fun send(command: ByteArray): ByteArray =
        found.await().let { tag -> withContext(Dispatchers.IO) { tag.send(command) } }

    fun close() {
        if (!found.completeExceptionally(NfcError.Cancelled()) && !found.isCancelled) {
            @OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
            if (found.getCompletionExceptionOrNull() == null) found.getCompleted().close()
        }
        activity.runOnUiThread { if (!activity.isDestroyed) adapter.disableReaderMode(activity) }
    }
}
