package io.github.hyodotdev.crosstive.contacts

import android.accounts.Account
import android.content.ContentProviderOperation
import android.content.ContentResolver
import android.content.ContentUris
import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract
import android.provider.ContactsContract.CommonDataKinds.Email
import android.provider.ContactsContract.CommonDataKinds.Event
import android.provider.ContactsContract.CommonDataKinds.Organization
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.ContactsContract.CommonDataKinds.StructuredName
import android.provider.ContactsContract.CommonDataKinds.StructuredPostal
import android.provider.ContactsContract.Contacts
import android.provider.ContactsContract.Data
import android.provider.ContactsContract.RawContacts

/** Writes one contact in one batch, which Android applies as a whole or not at all. */
internal class ContactWriter(private val resolver: ContentResolver) {
    /** Adds [details] to the account the user keeps new contacts in, and returns the contact's ID. */
    fun add(details: ContactDetails): String {
        val account = defaultAccount()
        val operations = arrayListOf(
            // Without an account the contact stays on this device.
            ContentProviderOperation.newInsert(RawContacts.CONTENT_URI)
                .withValue(RawContacts.ACCOUNT_TYPE, account?.type)
                .withValue(RawContacts.ACCOUNT_NAME, account?.name)
                // Others may write before this contact, never in the middle of it.
                .withYieldAllowed(true)
                .build()
        )
        val rows = listOfNotNull(name(details), organization(details)).filter(::hasText) + lists(details)
        rows.mapTo(operations) {
            ContentProviderOperation.newInsert(Data.CONTENT_URI)
                .withValues(it)
                .withValueBackReference(Data.RAW_CONTACT_ID, 0)
                .build()
        }
        val raw = resolver.applyBatch(ContactsContract.AUTHORITY, operations).first().uri
            ?: throw ContactsError.Failed("Android returned no contact.")
        return number(raw, RawContacts.CONTACT_ID)?.toString()
            ?: throw ContactsError.Failed("Android returned no contact.")
    }

    /** The account the user keeps new contacts in, which Android tells since version 13. */
    private fun defaultAccount(): Account? = when {
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA ->
            RawContacts.DefaultAccount.getDefaultAccountForNewContacts(resolver).account

        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU ->
            @Suppress("DEPRECATION")
            ContactsContract.Settings.getDefaultAccount(resolver)

        else -> null
    }

    /** A row the contact has, with its `data1` to `data10`. */
    private class Row(val id: Long, val account: Long, val kind: String, val data: List<String?>) {
        val uri: Uri get() = ContentUris.withAppendedId(Data.CONTENT_URI, id)
        val entry: Any? = ContactReader.entry(kind) { data[it - 1] }
    }

    /**
     * Writes the fields [details] has. A row that already says the same stays,
     * with what the module does not show of it. A contact joined from several
     * accounts has rows in each: a text goes into all of them, and a list
     * holds for them together.
     */
    fun update(contact: Uri, details: ContactDetails) {
        val raw = number(contact, Contacts.NAME_RAW_CONTACT_ID) ?: throw ContactsError.NotFound()
        val rows = rows(ContentUris.parseId(contact))
        val operations = ArrayList<ContentProviderOperation>()
        name(details)?.let { operations += texts(it, rows, raw, shown = listOf(2, 3)) }
        organization(details)?.let { operations += texts(it, rows, raw, shown = listOf(1, 4)) }
        val given = listOfNotNull(
            details.phones?.let { Phone.CONTENT_ITEM_TYPE },
            details.emails?.let { Email.CONTENT_ITEM_TYPE },
            details.addresses?.let { StructuredPostal.CONTENT_ITEM_TYPE },
            details.birthday?.let { Event.CONTENT_ITEM_TYPE }
        )
        // Each entry once, by its kind and what the module shows of it.
        val wanted = lists(details).associateBy { row ->
            val kind = row.getAsString(Data.MIMETYPE)
            kind to ContactReader.entry(kind) { row.getAsString("data$it")?.ifBlank { null } }
        }
        val stored = rows.filter { it.kind in given && it.entry != null }.groupBy { it.kind to it.entry }
        stored.filterKeys { it !in wanted }.values.flatten().mapTo(operations) {
            ContentProviderOperation.newDelete(it.uri).build()
        }
        wanted.filterKeys { it !in stored }.values.mapTo(operations) { insert(it, raw) }
        if (operations.isNotEmpty()) resolver.applyBatch(ContactsContract.AUTHORITY, operations)
    }

    /** Writes [text], a name or an organization, into one row of each account. */
    private fun texts(
        text: ContentValues,
        rows: List<Row>,
        raw: Long,
        shown: List<Int>
    ): List<ContentProviderOperation> {
        val kind = text.getAsString(Data.MIMETYPE)
        val stored = rows.filter { it.kind == kind }
        if (stored.isEmpty()) return if (hasText(text)) listOf(insert(text, raw)) else emptyList()
        val columns = text.keySet().filter { it != Data.MIMETYPE }
        // `list` shows the first row with a text. Another, such as a second job, only loses what is cleared.
        val first = stored.groupBy { it.account }.values.map { group ->
            group.firstOrNull { row -> shown.any { row.data[it - 1] != null } } ?: group.first()
        }
        return stored.mapNotNull { row ->
            val changes = ContentValues()
            for (column in columns) {
                val value = text.getAsString(column)
                if (row in first || value == null) changes.put(column, value)
            }
            if (changes.size() == 0) return@mapNotNull null
            ContentProviderOperation.newUpdate(row.uri).withValues(changes).build()
        }
    }

    /** The rows of a contact that hold its fields, in the order in which `list` reads them. */
    private fun rows(contact: Long): List<Row> {
        val columns = arrayOf(Data._ID, Data.RAW_CONTACT_ID, Data.MIMETYPE) + (1..10).map { "data$it" }
        val where = "${Data.CONTACT_ID} = $contact AND ${Data.MIMETYPE} IN (${ContactReader.KINDS})"
        val found = resolver.query(Data.CONTENT_URI, columns, where, null, Data._ID)
            ?: throw ContactsError.Failed("The contacts did not answer.")
        return found.use { row ->
            List(row.count) {
                row.moveToPosition(it)
                val data = (1..10).map { number -> row.getString(number + 2)?.ifBlank { null } }
                Row(row.getLong(0), row.getLong(1), row.getString(2), data)
            }
        }
    }

    private fun insert(row: ContentValues, raw: Long) = ContentProviderOperation.newInsert(Data.CONTENT_URI)
        .withValues(row)
        .withValue(Data.RAW_CONTACT_ID, raw)
        .build()

    private fun number(uri: Uri, column: String): Long? =
        resolver.query(uri, arrayOf(column), null, null, null)
            ?.use { if (it.moveToFirst() && !it.isNull(0)) it.getLong(0) else null }

    companion object {
        private fun row(kind: String) = ContentValues().apply { put(Data.MIMETYPE, kind) }

        /** Sets a column for a field that is set; an empty text clears it. */
        private fun ContentValues.field(column: String, text: String?) {
            if (text != null) put(column, text.ifEmpty { null })
        }

        private fun hasText(row: ContentValues): Boolean =
            row.keySet().any { it != Data.MIMETYPE && row.getAsString(it) != null }

        private fun name(details: ContactDetails): ContentValues? {
            if (details.givenName == null && details.familyName == null) return null
            return row(StructuredName.CONTENT_ITEM_TYPE).apply {
                field(StructuredName.GIVEN_NAME, details.givenName)
                field(StructuredName.FAMILY_NAME, details.familyName)
            }
        }

        private fun organization(details: ContactDetails): ContentValues? {
            if (details.company == null && details.jobTitle == null) return null
            return row(Organization.CONTENT_ITEM_TYPE).apply {
                field(Organization.COMPANY, details.company)
                field(Organization.TITLE, details.jobTitle)
            }
        }

        /** The rows for the phones, emails, addresses, and birthday. */
        fun lists(details: ContactDetails): List<ContentValues> = buildList {
            details.phones?.mapTo(this) {
                row(Phone.CONTENT_ITEM_TYPE).apply {
                    put(Phone.NUMBER, it.value)
                    ContactLabels.phone.write(it.label, this)
                }
            }
            details.emails?.mapTo(this) {
                row(Email.CONTENT_ITEM_TYPE).apply {
                    put(Email.ADDRESS, it.value)
                    ContactLabels.email.write(it.label, this)
                }
            }
            details.addresses?.mapTo(this) {
                row(StructuredPostal.CONTENT_ITEM_TYPE).apply {
                    field(StructuredPostal.STREET, it.street)
                    field(StructuredPostal.CITY, it.city)
                    field(StructuredPostal.REGION, it.region)
                    field(StructuredPostal.POSTCODE, it.postalCode)
                    field(StructuredPostal.COUNTRY, it.country)
                    ContactLabels.address.write(it.label, this)
                }
            }
            details.birthday?.ifEmpty { null }?.let {
                add(
                    row(Event.CONTENT_ITEM_TYPE).apply {
                        put(Event.START_DATE, it)
                        put(Event.TYPE, Event.TYPE_BIRTHDAY)
                    }
                )
            }
        }
    }
}
