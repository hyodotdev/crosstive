package io.github.hyodotdev.crosstive.nfc

import android.nfc.FormatException
import android.nfc.NdefMessage
import android.nfc.NdefRecord
import android.nfc.Tag
import android.nfc.TagLostException
import android.nfc.tech.IsoDep
import android.nfc.tech.MifareClassic
import android.nfc.tech.MifareUltralight
import android.nfc.tech.Ndef
import android.nfc.tech.NdefFormatable
import android.nfc.tech.NfcA
import android.nfc.tech.NfcB
import android.nfc.tech.NfcF
import android.nfc.tech.NfcV
import android.nfc.tech.TagTechnology
import java.io.IOException
import java.util.Locale

/** A tag near the phone. Its calls wait for the tag, so they stay off the main thread. */
internal class TagContent(private val tag: Tag) {
    /** The connection that `send` uses. A tag has one at a time. */
    private var connection: TagTechnology? = null

    fun describe(): NfcTag = asking {
        val ndef = Ndef.get(tag)
        val message = ndef?.use {
            it.connect()
            it.ndefMessage
        }
        NfcTag(
            id = tag.id?.takeIf { it.isNotEmpty() }?.joinToString("") { "%02x".format(it) },
            technologies = tag.techList.mapNotNull(TECHNOLOGIES::get),
            records = message?.records.orEmpty().map { it.toRecord() },
            writable = ndef?.isWritable ?: (NdefFormatable.get(tag) != null),
            capacity = ndef?.maxSize?.toUInt()
        )
    }

    fun write(message: NdefMessage, locks: Boolean) = asking {
        val ndef = Ndef.get(tag)
        if (ndef == null) {
            // A new tag takes its first records along with their form.
            val blank = NdefFormatable.get(tag) ?: throw NfcError.ReadOnly()
            blank.use {
                it.connect()
                if (locks) it.formatReadOnly(message) else it.format(message)
            }
            return@asking
        }
        if (!ndef.isWritable) throw NfcError.ReadOnly()
        if (message.byteArrayLength > ndef.maxSize) throw NfcError.TooLarge()
        ndef.use {
            it.connect()
            it.writeNdefMessage(message)
            if (locks && !it.makeReadOnly()) throw NfcError.Failed("The tag cannot be locked.")
        }
    }

    @Synchronized
    fun send(command: ByteArray): ByteArray = asking {
        val open = connection ?: language().also {
            it.connect()
            connection = it
        }
        when (open) {
            is IsoDep -> open.transceive(command)
            is MifareUltralight -> open.transceive(command)
            is MifareClassic -> open.transceive(command)
            is NfcF -> open.transceive(command)
            is NfcV -> open.transceive(command)
            is NfcB -> open.transceive(command)
            else -> (open as NfcA).transceive(command)
        }
    }

    /** The highest language that the tag speaks. */
    private fun language(): TagTechnology = IsoDep.get(tag)
        ?: MifareUltralight.get(tag)
        ?: MifareClassic.get(tag)
        ?: NfcF.get(tag)
        ?: NfcV.get(tag)
        ?: NfcB.get(tag)
        ?: NfcA.get(tag)
        ?: throw NfcError.Unavailable()

    fun close() {
        try {
            connection?.close()
        } catch (_: IOException) {
            // The tag is gone already.
        }
    }

    private inline fun <T> asking(work: () -> T): T = try {
        work()
    } catch (_: TagLostException) {
        throw NfcError.TagLost()
    } catch (error: IOException) {
        throw NfcError.Failed(error.message ?: "The tag did not answer.")
    } catch (error: FormatException) {
        throw NfcError.Failed(error.message ?: "The tag's records are damaged.")
    } catch (_: SecurityException) {
        // What Android says of a tag that another one replaced.
        throw NfcError.TagLost()
    }

    private companion object {
        val TECHNOLOGIES = mapOf(
            IsoDep::class.java.name to NfcTechnology.ISO7816,
            MifareUltralight::class.java.name to NfcTechnology.MIFARE_ULTRALIGHT,
            MifareClassic::class.java.name to NfcTechnology.MIFARE_CLASSIC,
            NfcF::class.java.name to NfcTechnology.FELICA,
            NfcV::class.java.name to NfcTechnology.ISO15693
        )
    }
}

internal fun messageOf(records: List<NewRecord>): NdefMessage {
    if (records.isEmpty()) throw NfcError.InvalidInput("There is no record to write.")
    return NdefMessage(records.map { it.toNdef() }.toTypedArray())
}

private fun NewRecord.toNdef(): NdefRecord {
    try {
        text?.let { return NdefRecord.createTextRecord(language ?: "en", it) }
        url?.let { return NdefRecord.createUri(it) }
        val kind = kind ?: throw NfcError.InvalidInput("A record needs a text, a url, or a kind.")
        val data = data ?: ByteArray(0)
        return if ('/' in kind) {
            NdefRecord.createMime(kind, data)
        } else {
            NdefRecord.createExternal(kind.substringBefore(':'), kind.substringAfter(':', ""), data)
        }
    } catch (error: IllegalArgumentException) {
        throw NfcError.InvalidInput(error.message ?: "A record is not valid.")
    }
}

private fun NdefRecord.toRecord(): NfcRecord {
    // The first byte tells how long the language is, and whether the text is UTF-16.
    val head = payload.firstOrNull()?.toInt() ?: 0
    val length = head and 0x3F
    // On a damaged tag it may be longer than what is there.
    val isText = tnf == NdefRecord.TNF_WELL_KNOWN && type.contentEquals(NdefRecord.RTD_TEXT) &&
        payload.size > length
    val language = if (isText) String(payload, 1, length, Charsets.US_ASCII) else null
    val text = language?.let {
        val from = 1 + it.length
        val charset = if (head and 0x80 == 0) Charsets.UTF_8 else Charsets.UTF_16
        String(payload, from, payload.size - from, charset)
    }
    // A media type and a name of its own are links for Android too.
    val url = if (tnf == NdefRecord.TNF_WELL_KNOWN || tnf == NdefRecord.TNF_ABSOLUTE_URI) {
        toUri()?.toString()
    } else {
        null
    }
    return NfcRecord(
        text = text,
        url = url,
        language = language,
        kind = when {
            text != null -> "text"
            url != null -> "url"
            else -> String(type, Charsets.US_ASCII).lowercase(Locale.ROOT)
        },
        data = payload
    )
}
