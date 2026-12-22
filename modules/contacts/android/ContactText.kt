package io.github.hyodotdev.crosstive.contacts

/** The rules for what JavaScript passes, the same as in `ios/ContactText.swift`. */
internal object ContactText {
    /** [details] with blank texts emptied and entries without a value left out. */
    fun checked(details: ContactDetails?, adding: Boolean): ContactDetails {
        val checked = ContactDetails(
            givenName = details?.givenName?.let(::filled),
            familyName = details?.familyName?.let(::filled),
            company = details?.company?.let(::filled),
            jobTitle = details?.jobTitle?.let(::filled),
            phones = details?.phones?.filter { it.value.isNotBlank() },
            emails = details?.emails?.filter { it.value.isNotBlank() },
            addresses = details?.addresses?.filter { address ->
                listOf(address.street, address.city, address.region, address.postalCode, address.country)
                    .any { !it.isNullOrBlank() }
            },
            birthday = details?.birthday?.let(::filled)
        )
        val birthday = checked.birthday
        if (!birthday.isNullOrEmpty() && !isBirthday(birthday)) {
            throw ContactsError.InvalidContact(
                "`birthday` is not a day as 1990-04-01 or --04-01: $birthday"
            )
        }
        val texts = with(checked) { listOf(givenName, familyName, company, jobTitle, birthday) }
        val lists = with(checked) { listOf(phones, emails, addresses) }
        if (adding && texts.all { it.isNullOrEmpty() } && lists.all { it.isNullOrEmpty() }) {
            throw ContactsError.InvalidContact("The contact has no field.")
        }
        return checked
    }

    private fun filled(text: String): String = text.ifBlank { "" }

    private val BIRTHDAY = Regex("(?:([0-9]{4})|-)-([0-9]{2})-([0-9]{2})")

    /** Whether [text] is `1990-04-01` or `--04-01`, and a day that exists. */
    fun isBirthday(text: String): Boolean {
        val (year, month, day) = BIRTHDAY.matchEntire(text)?.destructured ?: return false
        return exists(year.toIntOrNull(), month.toInt(), day.toInt())
    }

    /** What another app wrote: also `19900401`, and a time after the day. */
    private val STORED = Regex("(?:([0-9]{4})-?|--)([0-9]{1,2})-?([0-9]{1,2})(?:[T ].*)?")

    /** A stored birthday in the module's form, or `null` for one that names no day. */
    fun birthday(stored: String): String? {
        val (year, month, day) = STORED.matchEntire(stored.trim())?.destructured ?: return null
        // vCards write 1604 for a birthday without a year.
        val known = year.toIntOrNull()?.takeIf { it != 1604 }
        if (!exists(known, month.toInt(), day.toInt())) return null
        val start = if (known == null) "--" else "$year-"
        return start + month.padStart(2, '0') + "-" + day.padStart(2, '0')
    }

    /** Without a year, February has its 29th. */
    private fun exists(year: Int?, month: Int, day: Int): Boolean {
        val days = when (month) {
            2 -> if (year == null || (year % 4 == 0 && (year % 100 != 0 || year % 400 == 0))) 29 else 28
            4, 6, 9, 11 -> 30
            in 1..12 -> 31
            else -> return false
        }
        return year != 0 && day in 1..days
    }

    /** First and last name in one text, in the order in which Android takes it apart again. */
    fun fullName(givenName: String?, familyName: String?): String? {
        val parts = listOf(givenName, familyName).filterNot { it.isNullOrEmpty() }
        val isFamilyFirst = parts.all { part ->
            when (Character.UnicodeScript.of(part!!.codePointAt(0))) {
                Character.UnicodeScript.HAN,
                Character.UnicodeScript.HANGUL,
                Character.UnicodeScript.HIRAGANA,
                Character.UnicodeScript.KATAKANA -> true

                else -> false
            }
        }
        val ordered = if (isFamilyFirst) parts.reversed() else parts
        return ordered.joinToString(" ").ifEmpty { null }
    }
}
