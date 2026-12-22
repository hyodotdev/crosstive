import Foundation

/// The rules for what JavaScript passes, the same as in `android/ContactText.kt`.
enum ContactText {
    struct Birthday: Equatable {
        var year: Int?
        var month: Int
        var day: Int
    }

    /// `details` with blank texts emptied and entries without a value left out.
    static func checked(_ details: ContactDetails?, adding: Bool) throws(ContactsError)
        -> ContactDetails
    {
        let checked = ContactDetails(
            givenName: details?.givenName.map(filled),
            familyName: details?.familyName.map(filled),
            company: details?.company.map(filled),
            jobTitle: details?.jobTitle.map(filled),
            phones: details?.phones?.filter { !filled($0.value).isEmpty },
            emails: details?.emails?.filter { !filled($0.value).isEmpty },
            addresses: details?.addresses?.filter { address in
                [address.street, address.city, address.region, address.postalCode, address.country]
                    .contains { !filled($0 ?? "").isEmpty }
            },
            birthday: details?.birthday.map(filled)
        )
        if let text = checked.birthday, !text.isEmpty, birthday(text) == nil {
            throw .invalidContact(
                message: "`birthday` is not a day as 1990-04-01 or --04-01: \(text)")
        }
        let texts = [
            checked.givenName, checked.familyName, checked.company, checked.jobTitle,
            checked.birthday,
        ]
        let isEmpty =
            texts.allSatisfy { ($0 ?? "").isEmpty }
            && (checked.phones ?? []).isEmpty && (checked.emails ?? []).isEmpty
            && (checked.addresses ?? []).isEmpty
        if adding, isEmpty {
            throw .invalidContact(message: "The contact has no field.")
        }
        return checked
    }

    private static func filled(_ text: String) -> String {
        text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "" : text
    }

    /// Reads `1990-04-01` or `--04-01`, or returns `nil` for a day that does not exist.
    static func birthday(_ text: String) -> Birthday? {
        let bytes = Array(text.utf8)
        let hyphen = UInt8(ascii: "-")
        var year: Int?
        let rest: ArraySlice<UInt8>
        if bytes.starts(with: [hyphen, hyphen]) {
            rest = bytes.dropFirst(2)
        } else {
            guard bytes.count == 10, bytes[4] == hyphen, let read = number(bytes[0..<4]), read > 0
            else { return nil }
            year = read
            rest = bytes.dropFirst(5)
        }
        let start = rest.startIndex
        guard rest.count == 5, rest[start + 2] == hyphen,
            let month = number(rest[start..<start + 2]), (1...12).contains(month),
            let day = number(rest[(start + 3)...]),
            (1...days(in: month, of: year)).contains(day)
        else { return nil }
        return Birthday(year: year, month: month, day: day)
    }

    static func text(_ birthday: Birthday) -> String {
        let day = String(format: "%02d-%02d", birthday.month, birthday.day)
        guard let year = birthday.year else { return "--\(day)" }
        return String(format: "%04d-", year) + day
    }

    /// Without a year, February has its 29th.
    private static func days(in month: Int, of year: Int?) -> Int {
        switch month {
        case 2:
            guard let year else { return 29 }
            return year % 4 == 0 && (year % 100 != 0 || year % 400 == 0) ? 29 : 28
        case 4, 6, 9, 11: return 30
        default: return 31
        }
    }

    private static func number(_ digits: ArraySlice<UInt8>) -> Int? {
        var value = 0
        for digit in digits {
            guard (UInt8(ascii: "0")...UInt8(ascii: "9")).contains(digit) else { return nil }
            value = value * 10 + Int(digit - UInt8(ascii: "0"))
        }
        return value
    }
}
