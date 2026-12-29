//! Spec of the Nfc module: declarations only.

/// Reads and writes NFC tags held to the phone. Implemented in Swift and
/// Kotlin, and in TypeScript on the web.
#[crosstive::module(name = "Nfc", kind = "platform", platforms(android, ios, web))]
pub trait Nfc {
    /// Whether tags can be read now.
    async fn state(&self) -> Result<NfcState, NfcError>;

    /// Opens the settings where the user turns NFC on.
    #[crosstive::platforms(android)]
    fn open_settings_android(&self) -> Result<(), NfcError>;

    /// Waits for a tag and returns what is on it. iOS shows its own sheet
    /// meanwhile, on the other platforms the app tells the user what to do.
    /// Returns nothing when the user closed the sheet or `close` ended the wait.
    #[crosstive::requires(ios = "NFCReaderUsageDescription")]
    async fn read(&self, options: Option<NfcOptions>) -> Result<Option<NfcTag>, NfcError>;

    /// Waits for a tag and puts these records on it, in place of what was
    /// there. Returns the tag as it was before, in a browser without its
    /// records, or nothing as `read` does.
    #[crosstive::requires(ios = "NFCReaderUsageDescription")]
    async fn write(
        &self,
        records: Vec<NewRecord>,
        options: Option<WriteOptions>,
    ) -> Result<Option<NfcTag>, NfcError>;

    /// Waits for a tag and keeps the connection to it, for `send`, until
    /// `close`. Returns nothing as `read` does.
    #[crosstive::platforms(android, ios)]
    #[crosstive::requires(ios = "NFCReaderUsageDescription")]
    async fn open(&self, options: Option<NfcOptions>) -> Result<Option<NfcTag>, NfcError>;

    /// Sends a command to the tag of `open` in the tag's own language, and
    /// returns its answer.
    #[crosstive::platforms(android, ios)]
    async fn send(&self, command: Vec<u8>) -> Result<Vec<u8>, NfcError>;

    /// Ends `open`, and also a `read` or `write` that waits for a tag, which
    /// then returns nothing. Without one, nothing happens.
    async fn close(&self, options: Option<CloseOptions>) -> Result<(), NfcError>;
}

/// Whether tags can be read.
#[crosstive::enumeration]
pub enum NfcState {
    /// They can.
    On,
    /// The user turned NFC off.
    Off,
    /// The device or browser cannot read tags.
    Unavailable,
}

/// What to show while waiting for a tag.
#[crosstive::record]
pub struct NfcOptions {
    /// The text in the sheet of iOS. A plain one unless set.
    pub message_ios: Option<String>,
    /// The text in the sheet of iOS once the tag was read. The first text
    /// stays unless set.
    pub done_message_ios: Option<String>,
}

/// How to write.
#[crosstive::record]
pub struct WriteOptions {
    /// The text in the sheet of iOS. A plain one unless set.
    pub message_ios: Option<String>,
    /// The text in the sheet of iOS once the tag was written. The first text
    /// stays unless set.
    pub done_message_ios: Option<String>,
    /// Locks the tag, so nobody can ever write it again. This cannot be undone.
    /// `false` unless set.
    pub locks: Option<bool>,
}

/// How to end.
#[crosstive::record]
pub struct CloseOptions {
    /// The text in the sheet of iOS as it closes.
    pub message_ios: Option<String>,
    /// Shows the text as a failure in the sheet of iOS. `false` unless set.
    pub failed_ios: Option<bool>,
}

/// A tag.
#[crosstive::record]
pub struct NfcTag {
    /// The number the maker gave it, as hexadecimal digits. Some tags tell
    /// another one each time.
    pub id: Option<String>,
    /// The languages it speaks, for `send`.
    pub technologies: Vec<NfcTechnology>,
    /// What is on it. Empty for a tag without records.
    pub records: Vec<NfcRecord>,
    /// Whether records can be put on it.
    pub writable: bool,
    /// How many bytes of records it holds. `None` when the tag does not tell.
    pub capacity: Option<u32>,
}

/// A language that a tag speaks.
#[crosstive::enumeration]
pub enum NfcTechnology {
    /// ISO 7816 commands (APDUs), as of bank cards and passports.
    Iso7816,
    /// MIFARE Ultralight and NTAG.
    MifareUltralight,
    /// MIFARE Classic, which an iPhone cannot read.
    MifareClassic,
    /// FeliCa, as of transit cards in Japan.
    Felica,
    /// ISO 15693, which reaches further.
    Iso15693,
}

/// Something on a tag.
#[crosstive::record]
pub struct NfcRecord {
    /// The text of a text record.
    pub text: Option<String>,
    /// The link of a link record.
    pub url: Option<String>,
    /// The language of a text record, such as `en`.
    pub language: Option<String>,
    /// What kind it is: `text`, `url`, a media type such as `image/png`, or a
    /// name such as `example.com:ticket`. Empty for an empty record.
    pub kind: String,
    /// Its content as it is on the tag.
    pub data: Vec<u8>,
}

/// Something to put on a tag: a `text`, a `url`, or a `kind` with `data`.
#[crosstive::record]
pub struct NewRecord {
    /// A text.
    pub text: Option<String>,
    /// The language of the text, such as `en`, which is also the default.
    pub language: Option<String>,
    /// A link, which a phone opens when it is held to the tag.
    pub url: Option<String>,
    /// A media type such as `image/png`, or a name with your domain such as
    /// `example.com:ticket`.
    pub kind: Option<String>,
    /// The content of a `kind`.
    pub data: Option<Vec<u8>>,
}

/// Why an NFC operation failed.
#[crosstive::error]
pub enum NfcError {
    /// NFC is off.
    Off,
    /// The device or browser cannot read tags.
    Unavailable,
    /// The user did not allow it to the page.
    PermissionDenied,
    /// Another call waits for a tag or holds one, or the app is not on screen.
    Busy,
    /// No tag is open.
    NotOpen,
    /// The tag was taken away too early.
    TagLost,
    /// The tag cannot be written.
    ReadOnly,
    /// The records do not fit on the tag.
    TooLarge,
    /// The user held no tag to the phone in the time that iOS gives.
    TimedOut,
    /// There is no record to write, one lacks a text, a url, and a kind, or a
    /// url or a kind is not valid.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The system reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
