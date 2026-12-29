//! Spec of the AppIntegrity module: declarations only.

/// Proves to your server that a request comes from your app on a real device.
/// Implemented in Swift with App Attest, and in Kotlin with Play Integrity
/// and the Android Keystore. Your server checks each proof; the app cannot.
#[crosstive::module(name = "AppIntegrity", kind = "platform", platforms(android, ios))]
pub trait AppIntegrity {
    /// Returns whether this device can prove anything: App Attest on iOS, and
    /// Google Play on Android. It is `false` in the iOS simulator.
    fn is_available(&self) -> bool;

    /// Creates a key in the Secure Enclave and returns its ID. Keep the ID:
    /// one key serves for as long as the app is installed.
    #[crosstive::platforms(ios)]
    async fn create_key_ios(&self) -> Result<String, AppIntegrityError>;

    /// Has Apple confirm that the key belongs to your app on a real device,
    /// and returns the attestation object in Base64. It works once per key.
    /// The attestation holds the SHA-256 hash of `challenge`, a value from
    /// your server.
    #[crosstive::platforms(ios)]
    async fn attest_key_ios(
        &self,
        key_id: String,
        challenge: Vec<u8>,
    ) -> Result<String, AppIntegrityError>;

    /// Signs a request with an attested key, and returns the assertion object
    /// in Base64. It holds the SHA-256 hash of `data`, and needs no network.
    #[crosstive::platforms(ios)]
    async fn sign_ios(&self, key_id: String, data: Vec<u8>) -> Result<String, AppIntegrityError>;

    /// Gets Google Play ready, which takes a few seconds. Call it when the
    /// app starts, with the number of your Google Cloud project.
    #[crosstive::platforms(android)]
    async fn prepare_android(&self, cloud_project_number: String) -> Result<(), AppIntegrityError>;

    /// Returns an integrity token, which your server has Google decode. It
    /// holds `request_hash`, a hash of the request it is for, of up to 500
    /// characters.
    #[crosstive::platforms(android)]
    async fn token_android(&self, request_hash: String) -> Result<String, AppIntegrityError>;

    /// Creates a key in the device's secure hardware, which works without
    /// Google Play. The certificates hold `challenge`, a value from your
    /// server of up to 128 bytes. A key with the same ID is replaced.
    #[crosstive::platforms(android)]
    async fn create_key_android(
        &self,
        key_id: String,
        challenge: Vec<u8>,
    ) -> Result<Vec<String>, AppIntegrityError>;

    /// Signs data with a key of `create_key_android`, and returns the signature
    /// in Base64: ECDSA with SHA-256.
    #[crosstive::platforms(android)]
    async fn sign_android(
        &self,
        key_id: String,
        data: Vec<u8>,
    ) -> Result<String, AppIntegrityError>;
}

/// Why an AppIntegrity operation failed.
#[crosstive::error]
pub enum AppIntegrityError {
    /// The device cannot do it, such as the iOS simulator.
    Unavailable,
    /// There is no such key, or Apple attested it before or refuses it.
    /// Create another one.
    InvalidKey,
    /// `token_android` before `prepare_android`.
    NotPrepared,
    /// Apple or Google cannot be reached now, or gets too many requests. Try
    /// again later, with the same key.
    Network,
    /// Google Play is missing, turned off, or too old. Ask the user to update
    /// it.
    PlayUnavailable,
    /// `cloud_project_number` is not a number.
    InvalidInput {
        /// Which one, and why.
        message: String,
    },
    /// The system reported a failure.
    Failed {
        /// What the system reported.
        message: String,
    },
}
