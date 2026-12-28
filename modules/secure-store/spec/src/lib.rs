//! Spec of the SecureStore module: declarations only.

/// Small secrets, such as a session token, encrypted by the system: the
/// Keychain on iOS and tvOS, and a Keystore key on Android. Implemented in
/// Swift and Kotlin, and in TypeScript on the web, where the browser keeps a
/// key no script can read, but any script on the page can use.
#[crosstive::module(name = "SecureStore", kind = "platform")]
pub trait SecureStore {
    /// Returns the stored value, or nothing when the key is missing or the
    /// system discarded the encryption key.
    async fn get(&self, key: String) -> Result<Option<String>, SecureStoreError>;

    /// Stores `value` under `key`, replacing what was there.
    async fn set(&self, key: String, value: String) -> Result<(), SecureStoreError>;

    /// Removes the value. A missing key is not an error.
    async fn remove(&self, key: String) -> Result<(), SecureStoreError>;

    /// Moves a value that expo-secure-store saved with its default options
    /// into this store and returns it, or returns nothing when there is none.
    /// For an app that replaced Expo and keeps its users signed in. A value
    /// already in this store wins over the old one. expo-secure-store saves
    /// nothing on the web.
    async fn import_from_expo(&self, key: String) -> Result<Option<String>, SecureStoreError>;
}

/// Why a SecureStore operation failed.
#[crosstive::error]
pub enum SecureStoreError {
    /// The device is locked, and the Keychain opens secrets only when it is
    /// not. Android opens them on a locked device too.
    Locked,
    /// The operating system or the browser reported a failure.
    Failed {
        /// What it reported.
        message: String,
    },
}
