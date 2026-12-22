package io.github.hyodotdev.crosstive.contacts

import android.content.ContentValues
import android.provider.ContactsContract.CommonDataKinds.BaseTypes
import android.provider.ContactsContract.CommonDataKinds.Email
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.ContactsContract.CommonDataKinds.StructuredPostal

/** Android's types of one kind of row as the words that `ios/ContactFields.swift` uses too. */
internal class ContactLabels(private val words: Map<Int, String>) {
    /** The word for a row's type, or the user's own [label]. */
    fun word(type: Int?, label: String?): String? =
        if (type == null || type == BaseTypes.TYPE_CUSTOM) label?.ifEmpty { null } else words[type]

    /** Writes [word] as a type, or as a label when Android has no type for it. */
    fun write(word: String?, row: ContentValues) {
        if (word.isNullOrEmpty()) return
        val type = words.entries.firstOrNull { it.value == word }?.key
        row.put(TYPE, type ?: BaseTypes.TYPE_CUSTOM)
        if (type == null) row.put(LABEL, word)
    }

    companion object {
        // The same columns for phones, emails, and addresses.
        const val TYPE = Phone.TYPE
        const val LABEL = Phone.LABEL

        val phone = ContactLabels(
            mapOf(
                Phone.TYPE_HOME to "home",
                Phone.TYPE_WORK to "work",
                Phone.TYPE_MOBILE to "mobile",
                Phone.TYPE_MAIN to "main",
                Phone.TYPE_OTHER to "other",
                Phone.TYPE_FAX_HOME to "home fax",
                Phone.TYPE_FAX_WORK to "work fax",
                Phone.TYPE_OTHER_FAX to "other fax",
                Phone.TYPE_PAGER to "pager",
                Phone.TYPE_CALLBACK to "callback",
                Phone.TYPE_CAR to "car",
                Phone.TYPE_COMPANY_MAIN to "company main",
                Phone.TYPE_ISDN to "isdn",
                Phone.TYPE_RADIO to "radio",
                Phone.TYPE_TELEX to "telex",
                Phone.TYPE_TTY_TDD to "tty",
                Phone.TYPE_WORK_MOBILE to "work mobile",
                Phone.TYPE_WORK_PAGER to "work pager",
                Phone.TYPE_ASSISTANT to "assistant",
                Phone.TYPE_MMS to "mms"
            )
        )

        val email = ContactLabels(
            mapOf(
                Email.TYPE_HOME to "home",
                Email.TYPE_WORK to "work",
                Email.TYPE_MOBILE to "mobile",
                Email.TYPE_OTHER to "other"
            )
        )

        val address = ContactLabels(
            mapOf(
                StructuredPostal.TYPE_HOME to "home",
                StructuredPostal.TYPE_WORK to "work",
                StructuredPostal.TYPE_OTHER to "other"
            )
        )
    }
}
