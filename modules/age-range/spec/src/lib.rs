//! Spec of the AgeRange module: declarations only.

/// Asks for the user's age range, which the user or a guardian told Apple or
/// Google Play. Implemented in Swift with Declared Age Range, from iOS 26,
/// and in Kotlin with Play Age Signals. No birthday is shared.
#[crosstive::module(name = "AgeRange", kind = "platform", platforms(android, ios))]
pub trait AgeRange {
    /// Returns what the law where the user lives asks of the app. The list is
    /// empty where nothing applies, and before iOS 26.2.
    async fn requirements(&self) -> Result<Vec<AgeRequirement>, AgeRangeError>;

    /// Asks for the user's age range, and returns nothing when it is not
    /// shared. The system asks the user where it has to, and remembers the
    /// answer. `ages` are the one to three ages that matter to the app, at
    /// least two years apart, such as `[13, 16, 18]`. Google Play takes them
    /// from the Play Console instead.
    async fn request(&self, ages: Vec<u32>) -> Result<Option<UserAge>, AgeRangeError>;

    /// Tells the user about a significant change of the app, where
    /// `requirements` holds `UpdateNotice`. It returns when the user has
    /// acknowledged it. Needs iOS 26.4.
    #[crosstive::platforms(ios)]
    async fn show_update_notice_ios(&self, description: String) -> Result<(), AgeRangeError>;
}

/// The age range of a user.
#[crosstive::record]
pub struct UserAge {
    /// The user is this old or older; `0` below the lowest of the ages.
    pub at_least: u32,
    /// The user is younger than this. Nothing from the highest age on.
    pub under: Option<u32>,
    /// Where the age comes from. Nothing when the system does not tell.
    pub source: Option<AgeSource>,
    /// Whether a guardian limits who the user communicates with. Always
    /// `false` on Android.
    pub limits_communication: bool,
    /// On Android, whether a guardian allows the last significant change of
    /// the app. Nothing where no such change needs it.
    pub change_approval_android: Option<ChangeApproval>,
    /// On Android, the ID by which Google Play tells your server that a
    /// guardian no longer allows the app. Nothing for other users.
    pub install_id_android: Option<String>,
}

/// Where an age comes from.
#[crosstive::enumeration]
pub enum AgeSource {
    /// The user said so.
    User,
    /// A parent or guardian said so.
    Guardian,
    /// Google estimated it.
    Estimated,
    /// It was checked, for example with an ID card.
    Verified,
}

/// A guardian's answer to a significant change of the app.
#[crosstive::enumeration]
pub enum ChangeApproval {
    /// The guardian allows it.
    Approved,
    /// The guardian has not answered.
    Pending,
    /// The guardian refuses it.
    Declined,
}

/// What a law asks of the app for this user. Google Play reports only
/// `AgeRange`.
#[crosstive::enumeration]
pub enum AgeRequirement {
    /// The app has to ask for the age range.
    AgeRange,
    /// The app has to tell an adult about a significant change.
    UpdateNotice,
    /// A guardian has to allow a significant change.
    ParentalConsent,
}

/// Why an AgeRange operation failed.
#[crosstive::error]
pub enum AgeRangeError {
    /// The app is not on screen, so the question cannot be shown.
    Busy,
    /// `ages` are not one to three ages at least two years apart.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// The system is too old, or Google Play does not support the device.
    Unavailable,
    /// The law asks the user to confirm their age in Google Play first.
    VerificationRequired,
    /// Google Play is missing or too old, or did not install the app.
    PlayUnavailable,
    /// Apple or Google cannot be reached now. Try again later.
    Network,
    /// The system reported a failure.
    Failed {
        /// What the system reported.
        message: String,
    },
}
