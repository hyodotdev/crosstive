//! Spec of the Contacts module: declarations only.

/// Reads and changes the contacts on the device, and lets the user choose
/// one in the system's own screen, which needs no permission. Implemented
/// in Swift and Kotlin.
#[crosstive::module(name = "Contacts", kind = "platform", platforms(android, ios))]
pub trait Contacts {
    /// Shows the system's list and returns the contact the user chose, or
    /// nothing when they closed it. Needs no permission. Android 17 hands
    /// over the name, the phones, and the emails; an older one lists phone
    /// numbers and hands over the name and the number the user chose, or the
    /// whole contact when the app may read the contacts.
    async fn pick(&self) -> Result<Option<Contact>, ContactsError>;

    /// Asks to read and change the contacts the first time, and returns the
    /// access the user gave. Later calls return it without asking, except on
    /// Android, which asks once more after a refusal.
    #[crosstive::requires(
        ios = "NSContactsUsageDescription",
        android = "android.permission.READ_CONTACTS",
        android = "android.permission.WRITE_CONTACTS"
    )]
    async fn request_permission(&self) -> Result<ContactsPermission, ContactsError>;

    /// The access the user gave so far, without asking.
    async fn permission(&self) -> ContactsPermission;

    /// Shows the system's screen in which the user chooses the contacts the
    /// app may read, while the access is `Limited`. Returns the IDs of those
    /// they added, which are none when they closed it. With `Granted`, the
    /// only access to read before iOS 18, it returns none at once.
    #[crosstive::platforms(ios)]
    async fn show_access_picker_ios(&self) -> Result<Vec<String>, ContactsError>;

    /// The contacts the app may read, by name in the order of the device's
    /// language.
    async fn list(&self, options: ContactQuery) -> Result<Vec<Contact>, ContactsError>;

    /// One contact, or nothing when there is none with this ID.
    async fn find(&self, id: String) -> Result<Option<Contact>, ContactsError>;

    /// The picture of a contact as a `file://` URI in the cache directory,
    /// or nothing when it has none.
    async fn image(&self, id: String) -> Result<Option<String>, ContactsError>;

    /// Adds a contact and returns its ID.
    async fn add(&self, contact: ContactDetails) -> Result<String, ContactsError>;

    /// Replaces the fields of a contact that are set, and keeps the others.
    /// An empty text or list clears a field.
    async fn update(&self, id: String, contact: ContactDetails) -> Result<(), ContactsError>;

    /// Deletes a contact.
    async fn remove(&self, id: String) -> Result<(), ContactsError>;

    /// Opens the system's screen for a new contact, filled in with `contact`
    /// when it is given, for the user to save. Needs no permission. Returns
    /// whether they saved it.
    async fn show_new(&self, contact: Option<ContactDetails>) -> Result<bool, ContactsError>;

    /// The contacts changed, in this app or another, while the app runs.
    /// Arrives only after the user allowed the contacts.
    #[crosstive::event]
    fn changed(&self) -> ContactsChange;
}

/// The access the user gave to the contacts.
#[crosstive::enumeration]
pub enum ContactsPermission {
    /// Every contact.
    Granted,
    /// Only the contacts the user chose. iOS 18 or later.
    Limited,
    /// None.
    Denied,
    /// The app has not asked.
    NotAsked,
}

/// Which contacts `list` returns.
#[crosstive::record]
pub struct ContactQuery {
    /// Text the name holds, in any case. Every contact unless set.
    pub name: Option<String>,
    /// How many to skip. `0` unless set.
    pub offset: Option<u32>,
    /// The most to return. Every contact unless set.
    pub limit: Option<u32>,
}

/// A person or a company in the contacts.
#[crosstive::record]
pub struct Contact {
    /// Identifies the contact on this device.
    pub id: String,
    /// The whole name as the system writes it, or the company without one.
    pub name: String,
    /// First name.
    pub given_name: Option<String>,
    /// Last name.
    pub family_name: Option<String>,
    /// Company.
    pub company: Option<String>,
    /// Role in the company.
    pub job_title: Option<String>,
    /// Phone numbers, as they were typed.
    pub phones: Vec<LabeledValue>,
    /// Email addresses.
    pub emails: Vec<LabeledValue>,
    /// Postal addresses.
    pub addresses: Vec<PostalAddress>,
    /// Birthday as `1990-04-01`, or `--04-01` without a year.
    pub birthday: Option<String>,
    /// Whether it has a picture.
    pub has_image: bool,
}

/// The fields of a contact to write.
#[crosstive::record]
pub struct ContactDetails {
    /// First name.
    pub given_name: Option<String>,
    /// Last name.
    pub family_name: Option<String>,
    /// Company.
    pub company: Option<String>,
    /// Role in the company.
    pub job_title: Option<String>,
    /// Phone numbers.
    pub phones: Option<Vec<LabeledValueDetails>>,
    /// Email addresses.
    pub emails: Option<Vec<LabeledValueDetails>>,
    /// Postal addresses.
    pub addresses: Option<Vec<PostalAddressDetails>>,
    /// Birthday as `1990-04-01`, or `--04-01` without a year.
    pub birthday: Option<String>,
}

/// A phone number or an email address to write.
#[crosstive::record]
pub struct LabeledValueDetails {
    /// `home`, `work`, `mobile`, or a word of the user's own. None unless
    /// set.
    pub label: Option<String>,
    /// The number or the address.
    pub value: String,
}

/// A postal address to write.
#[crosstive::record]
pub struct PostalAddressDetails {
    /// `home`, `work`, or a word of the user's own. None unless set.
    pub label: Option<String>,
    /// Street and number.
    pub street: Option<String>,
    /// City.
    pub city: Option<String>,
    /// State or province.
    pub region: Option<String>,
    /// Postal code.
    pub postal_code: Option<String>,
    /// Country.
    pub country: Option<String>,
}

/// A phone number or an address with what it is for.
#[crosstive::record]
pub struct LabeledValue {
    /// `home`, `work`, `mobile`, `main`, `other`, `home fax`, `work fax`,
    /// `other fax`, `pager`, or another word, such as the user's own.
    pub label: Option<String>,
    /// The number or the address.
    pub value: String,
}

/// A postal address.
#[crosstive::record]
pub struct PostalAddress {
    /// `home`, `work`, `other`, or another word, such as the user's own.
    pub label: Option<String>,
    /// Street and number.
    pub street: Option<String>,
    /// City.
    pub city: Option<String>,
    /// State or province.
    pub region: Option<String>,
    /// Postal code.
    pub postal_code: Option<String>,
    /// Country.
    pub country: Option<String>,
}

/// Tells that the contacts changed. Read them again to see how.
#[crosstive::record]
pub struct ContactsChange {
    /// When, in milliseconds since 1970.
    pub at: f64,
}

/// Why a Contacts operation failed.
#[crosstive::error]
pub enum ContactsError {
    /// The user did not allow the contacts.
    PermissionDenied,
    /// No contact the app may read has this ID.
    NotFound,
    /// The app is not on screen, or another screen of this module is open.
    Busy,
    /// A birthday is not in its form, or a contact to add has no field.
    InvalidInput {
        /// Which field, and why.
        message: String,
    },
    /// The device has no contacts app.
    Unavailable,
    /// The operating system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
