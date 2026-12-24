import Contacts
import Foundation

/// A `CNContact` as the module's records, and back.
enum ContactFields {
    /// What a contact is read with. `note` is not among them: it needs an entitlement from Apple.
    static var keys: [any CNKeyDescriptor] {
        [
            CNContactFormatter.descriptorForRequiredKeys(for: .fullName),
            CNContactGivenNameKey as any CNKeyDescriptor,
            CNContactFamilyNameKey as any CNKeyDescriptor,
            CNContactOrganizationNameKey as any CNKeyDescriptor,
            CNContactJobTitleKey as any CNKeyDescriptor,
            CNContactPhoneNumbersKey as any CNKeyDescriptor,
            CNContactEmailAddressesKey as any CNKeyDescriptor,
            CNContactPostalAddressesKey as any CNKeyDescriptor,
            CNContactBirthdayKey as any CNKeyDescriptor,
            CNContactImageDataAvailableKey as any CNKeyDescriptor,
        ]
    }

    static func name(of contact: CNContact) -> String {
        filled(CNContactFormatter.string(from: contact, style: .fullName) ?? "")
            ?? contact.organizationName
    }

    static func read(_ contact: CNContact) -> Contact {
        Contact(
            id: contact.identifier,
            name: name(of: contact),
            givenName: filled(contact.givenName),
            familyName: filled(contact.familyName),
            company: filled(contact.organizationName),
            jobTitle: filled(contact.jobTitle),
            phones: contact.phoneNumbers.map(phone),
            emails: contact.emailAddresses.map(email),
            addresses: contact.postalAddresses.map(address),
            birthday: contact.birthday.flatMap(birthday),
            // Reading a key the system's picker left out would stop the app.
            hasPicture: contact.isKeyAvailable(CNContactImageDataAvailableKey)
                && contact.imageDataAvailable
        )
    }

    /// Sets the fields that `details` has; an empty one clears the field. An entry of a list that
    /// already says the same stays, with its identifier and what the module does not show of it.
    static func write(_ details: ContactDetails, to contact: CNMutableContact) {
        if let givenName = details.givenName { contact.givenName = givenName }
        if let familyName = details.familyName { contact.familyName = familyName }
        if let company = details.company { contact.organizationName = company }
        if let jobTitle = details.jobTitle { contact.jobTitle = jobTitle }
        if let phones = details.phones {
            let wanted = phones.map {
                CNLabeledValue(
                    label: ContactLabels.label($0.label),
                    value: CNPhoneNumber(stringValue: $0.value))
            }
            contact.phoneNumbers = merged(wanted, contact.phoneNumbers, by: phone)
        }
        if let emails = details.emails {
            let wanted = emails.map {
                CNLabeledValue(label: ContactLabels.label($0.label), value: $0.value as NSString)
            }
            contact.emailAddresses = merged(wanted, contact.emailAddresses, by: email)
        }
        if let addresses = details.addresses {
            let wanted = addresses.map {
                CNLabeledValue(label: ContactLabels.label($0.label), value: postal($0))
            }
            contact.postalAddresses = merged(wanted, contact.postalAddresses, by: address)
        }
        if let text = details.birthday, text != contact.birthday.flatMap(birthday) {
            contact.birthday = ContactText.birthday(text).map {
                DateComponents(
                    calendar: Calendar(identifier: .gregorian), year: $0.year, month: $0.month,
                    day: $0.day)
            }
        }
    }

    /// `wanted`, where a value of `stored` stands for each one that shows the same.
    private static func merged<Value: NSCopying & NSSecureCoding, Shown: Equatable>(
        _ wanted: [CNLabeledValue<Value>], _ stored: [CNLabeledValue<Value>],
        by shown: (CNLabeledValue<Value>) -> Shown
    ) -> [CNLabeledValue<Value>] {
        var left = stored
        return wanted.map { entry in
            guard let index = left.firstIndex(where: { shown($0) == shown(entry) }) else {
                return entry
            }
            return left.remove(at: index)
        }
    }

    private static func phone(_ entry: CNLabeledValue<CNPhoneNumber>) -> LabeledValue {
        LabeledValue(label: ContactLabels.word(entry.label), value: entry.value.stringValue)
    }

    private static func email(_ entry: CNLabeledValue<NSString>) -> LabeledValue {
        LabeledValue(label: ContactLabels.word(entry.label), value: entry.value as String)
    }

    private static func address(_ entry: CNLabeledValue<CNPostalAddress>) -> PostalAddress {
        PostalAddress(
            label: ContactLabels.word(entry.label),
            street: filled(entry.value.street),
            city: filled(entry.value.city),
            region: filled(entry.value.state),
            postalCode: filled(entry.value.postalCode),
            country: filled(entry.value.country)
        )
    }

    private static func postal(_ address: PostalAddressDetails) -> CNPostalAddress {
        let postal = CNMutablePostalAddress()
        postal.street = address.street ?? ""
        postal.city = address.city ?? ""
        postal.state = address.region ?? ""
        postal.postalCode = address.postalCode ?? ""
        postal.country = address.country ?? ""
        return postal
    }

    private static func birthday(_ parts: DateComponents) -> String? {
        guard let month = parts.month, let day = parts.day else { return nil }
        // vCards write 1604 for a birthday without a year.
        let year = parts.year.flatMap { $0 == 1604 || $0 > 9999 ? nil : $0 }
        return ContactText.text(.init(year: year, month: month, day: day))
    }

    private static func filled(_ text: String) -> String? { text.isEmpty ? nil : text }
}

/// The system's labels as the words that `android/ContactLabels.kt` uses too.
enum ContactLabels {
    private static let words: [(label: String, word: String)] = [
        (CNLabelHome, "home"),
        (CNLabelWork, "work"),
        (CNLabelPhoneNumberMobile, "mobile"),
        (CNLabelPhoneNumberMain, "main"),
        (CNLabelOther, "other"),
        (CNLabelPhoneNumberHomeFax, "home fax"),
        (CNLabelPhoneNumberWorkFax, "work fax"),
        (CNLabelPhoneNumberOtherFax, "other fax"),
        (CNLabelPhoneNumberPager, "pager"),
    ]

    static func word(_ label: String?) -> String? {
        guard let label, !label.isEmpty else { return nil }
        if let known = words.first(where: { $0.label == label }) { return known.word }
        // Another label of the system's, such as `_$!<School>!$_`.
        guard label.hasPrefix("_$!<"), label.hasSuffix(">!$_") else { return label }
        return String(label.dropFirst(4).dropLast(4)).lowercased()
    }

    static func label(_ word: String?) -> String? {
        guard let word, !word.isEmpty else { return nil }
        return words.first { $0.word == word }?.label ?? word
    }
}
