package io.github.hyodotdev.crosstive.contacts

import android.content.ContentResolver
import android.content.ContentUris
import android.database.Cursor
import android.net.Uri
import android.provider.ContactsContract.CommonDataKinds.Email
import android.provider.ContactsContract.CommonDataKinds.Event
import android.provider.ContactsContract.CommonDataKinds.Organization
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.ContactsContract.CommonDataKinds.StructuredName
import android.provider.ContactsContract.CommonDataKinds.StructuredPostal
import android.provider.ContactsContract.Contacts
import android.provider.ContactsContract.Data
import android.provider.ContactsContract.DisplayNameSources
import java.text.Normalizer

/**
 * Reads contacts with two queries however many there are: one for the
 * contacts, and one for the rows with their fields.
 */
internal class ContactReader(private val resolver: ContentResolver) {
    /** A contact without its fields. */
    private class Head(val id: Long, val name: String, val hasPicture: Boolean)

    /** What the rows of one contact hold so far. */
    private class Fields {
        var givenName: String? = null
        var familyName: String? = null
        var company: String? = null
        var jobTitle: String? = null
        var birthday: String? = null
        val phones = LinkedHashSet<LabeledValue>()
        val emails = LinkedHashSet<LabeledValue>()
        val addresses = LinkedHashSet<PostalAddress>()
    }

    fun list(query: ContactQuery): List<Contact> {
        val offset = query.offset?.toLong() ?: 0
        val limit = query.limit?.toLong() ?: Long.MAX_VALUE
        if (limit == 0L) return emptyList()
        val name = query.name?.ifEmpty { null }?.let(::composed)
        val heads = mutableListOf<Head>()
        var matched = 0L
        // The provider sorts this column by the rules of the device's language.
        rows(Contacts.CONTENT_URI, HEAD, null, "${Contacts.SORT_KEY_PRIMARY}, ${Contacts._ID}") { row ->
            while (heads.size < limit && row.moveToNext()) {
                val head = head(row)
                if (name != null && !composed(head.name).contains(name, ignoreCase = true)) continue
                if (matched++ >= offset) heads += head
            }
        }
        return withFields(heads)
    }

    fun find(id: String): Contact? {
        val number = contactId(id) ?: return null
        val head = rows(Contacts.CONTENT_URI, HEAD, "${Contacts._ID} = $number", null) { row ->
            if (row.moveToFirst()) head(row) else null
        }
        return withFields(listOfNotNull(head)).firstOrNull()
    }

    /** The ID Android has for [id], or `null` when no contact has it. */
    fun contactId(id: String): Long? {
        val number = id.toLongOrNull()
        // A picker that shares no number gave the lookup key, see `shared`.
        val uri = if (number == null) {
            Uri.withAppendedPath(Contacts.CONTENT_LOOKUP_URI, id)
        } else {
            ContentUris.withAppendedId(Contacts.CONTENT_URI, number)
        }
        return try {
            rows(uri, arrayOf(Contacts._ID), null, null) { if (it.moveToFirst()) it.getLong(0) else null }
        } catch (_: IllegalArgumentException) {
            // Neither a number nor a lookup key.
            null
        }
    }

    /** The one contact in what a picker shares: rows with its phones and emails. */
    fun shared(uri: Uri): Contact? = rows(uri, null, null, null) { row ->
        if (!row.moveToFirst()) return@rows null

        fun text(column: String): String? = row.getColumnIndex(column).takeIf { it >= 0 }?.let(row::getString)
        val key = text(Data.LOOKUP_KEY)
        val fields = Fields()
        // Without a column of its own, the number stays unknown and the durable key stands for it.
        val id = text(Data.CONTACT_ID) ?: key.orEmpty()
        val name = text(Data.DISPLAY_NAME_PRIMARY).orEmpty()
        val hasPicture = text(Data.PHOTO_URI) != null
        do {
            if (text(Data.LOOKUP_KEY) != key) continue
            val value = text(Data.DATA1)?.ifBlank { null } ?: continue
            val type = text(ContactLabels.TYPE)?.toIntOrNull()
            val label = text(ContactLabels.LABEL)
            when (text(Data.MIMETYPE)) {
                Phone.CONTENT_ITEM_TYPE ->
                    fields.phones += LabeledValue(ContactLabels.phone.word(type, label), value)

                Email.CONTENT_ITEM_TYPE ->
                    fields.emails += LabeledValue(ContactLabels.email.word(type, label), value)

                StructuredName.CONTENT_ITEM_TYPE -> {
                    fields.givenName = text(StructuredName.GIVEN_NAME)?.ifBlank { null }
                    fields.familyName = text(StructuredName.FAMILY_NAME)?.ifBlank { null }
                }
            }
        } while (row.moveToNext())
        contact(id, name, hasPicture, fields)
    }

    private fun head(row: Cursor): Head {
        // Without a name Android shows a number or an address, which is not one.
        val isName = row.getInt(2) != DisplayNameSources.PHONE && row.getInt(2) != DisplayNameSources.EMAIL
        return Head(row.getLong(0), row.getString(1).takeIf { isName }.orEmpty(), !row.isNull(3))
    }

    private fun withFields(heads: List<Head>): List<Contact> {
        if (heads.isEmpty()) return emptyList()
        val fields = HashMap<Long, Fields>(heads.size * 2)
        heads.forEach { fields[it.id] = Fields() }
        // A long list of IDs costs more than reading the rows of every contact.
        val some = if (heads.size > MOST_IDS) {
            ""
        } else {
            " AND ${Data.CONTACT_ID} IN (${heads.joinToString(",") { "${it.id}" }})"
        }
        rows(Data.CONTENT_URI, DATA, "${Data.MIMETYPE} IN ($KINDS)$some", Data._ID) { row ->
            while (row.moveToNext()) fields[row.getLong(0)]?.let { read(row, it) }
        }
        return heads.map { contact(it.id.toString(), it.name, it.hasPicture, fields.getValue(it.id)) }
    }

    private fun contact(id: String, name: String, hasPicture: Boolean, fields: Fields) = Contact(
        id = id,
        name = name,
        givenName = fields.givenName,
        familyName = fields.familyName,
        company = fields.company,
        jobTitle = fields.jobTitle,
        phones = fields.phones.toList(),
        emails = fields.emails.toList(),
        addresses = fields.addresses.toList(),
        birthday = fields.birthday,
        hasPicture = hasPicture
    )

    /** Adds one row. Of a contact joined from several accounts, the first row with a text counts. */
    private fun read(row: Cursor, fields: Fields) {
        fun data(number: Int): String? = row.getString(number + 1)?.ifBlank { null }
        when (val kind = row.getString(1)) {
            StructuredName.CONTENT_ITEM_TYPE -> if (fields.givenName == null && fields.familyName == null) {
                fields.givenName = data(2)
                fields.familyName = data(3)
            }

            Organization.CONTENT_ITEM_TYPE -> if (fields.company == null && fields.jobTitle == null) {
                fields.company = data(1)
                fields.jobTitle = data(4)
            }

            else -> when (val entry = entry(kind, ::data)) {
                is PostalAddress -> fields.addresses += entry

                is LabeledValue -> {
                    val list = if (kind == Phone.CONTENT_ITEM_TYPE) fields.phones else fields.emails
                    list += entry
                }

                is String -> if (fields.birthday == null) fields.birthday = entry
            }
        }
    }

    private fun <T> rows(
        uri: Uri,
        columns: Array<String>?,
        where: String?,
        order: String?,
        read: (Cursor) -> T
    ): T {
        val cursor = resolver.query(uri, columns, where, null, order)
            ?: throw ContactsError.Failed("The contacts did not answer.")
        return cursor.use(read)
    }

    private fun composed(text: String): String = Normalizer.normalize(text, Normalizer.Form.NFC)

    companion object {
        /**
         * What the module shows of a row with a phone, an email, an address, or
         * a birthday, from its `data1` to `data10`; `null` when that is nothing.
         */
        fun entry(kind: String, data: (Int) -> String?): Any? {
            val type = data(2)?.toIntOrNull()
            return when (kind) {
                Phone.CONTENT_ITEM_TYPE ->
                    data(1)?.let { LabeledValue(ContactLabels.phone.word(type, data(3)), it) }

                Email.CONTENT_ITEM_TYPE ->
                    data(1)?.let { LabeledValue(ContactLabels.email.word(type, data(3)), it) }

                // An address of nothing but a post office box has no part to show.
                StructuredPostal.CONTENT_ITEM_TYPE -> PostalAddress(
                    label = ContactLabels.address.word(type, data(3)),
                    street = data(4),
                    city = data(7),
                    region = data(8),
                    postalCode = data(9),
                    country = data(10)
                ).takeIf { listOf(4, 7, 8, 9, 10).any { data(it) != null } }

                Event.CONTENT_ITEM_TYPE ->
                    if (type == Event.TYPE_BIRTHDAY) data(1)?.let(ContactText::birthday) else null

                else -> null
            }
        }

        private const val MOST_IDS = 500

        private val HEAD = arrayOf(
            Contacts._ID,
            Contacts.DISPLAY_NAME_PRIMARY,
            Contacts.DISPLAY_NAME_SOURCE,
            Contacts.PHOTO_URI
        )

        /** The contact, the kind of row, and then `data1` to `data10`, whose names depend on the kind. */
        private val DATA = arrayOf(
            Data.CONTACT_ID,
            Data.MIMETYPE,
            Data.DATA1,
            Data.DATA2,
            Data.DATA3,
            Data.DATA4,
            Data.DATA5,
            Data.DATA6,
            Data.DATA7,
            Data.DATA8,
            Data.DATA9,
            Data.DATA10
        )

        /** The kinds of rows the module reads, as SQL lists them. */
        val KINDS = listOf(
            StructuredName.CONTENT_ITEM_TYPE,
            Organization.CONTENT_ITEM_TYPE,
            Phone.CONTENT_ITEM_TYPE,
            Email.CONTENT_ITEM_TYPE,
            StructuredPostal.CONTENT_ITEM_TYPE,
            Event.CONTENT_ITEM_TYPE
        ).joinToString { "'$it'" }
    }
}
