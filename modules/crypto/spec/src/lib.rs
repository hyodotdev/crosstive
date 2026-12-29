//! Spec of the Crypto module.

/// Hashing, encryption, and secure random values, implemented in Rust.
#[crosstive::module(name = "Crypto", kind = "rust")]
pub trait Crypto {
    /// Returns the digest of `data`.
    fn digest(&self, algorithm: DigestAlgorithm, data: Vec<u8>) -> Vec<u8>;

    /// Returns the HMAC of `data` with `key`, which a server that has the key
    /// checks.
    fn hmac(&self, algorithm: DigestAlgorithm, key: Vec<u8>, data: Vec<u8>) -> Vec<u8>;

    /// Encrypts `data` with AES-GCM. `key` has 16 or 32 bytes. Returns a new
    /// random nonce of 12 bytes, the encrypted data, and the tag of 16 bytes,
    /// one after the other.
    fn encrypt(&self, key: Vec<u8>, data: Vec<u8>) -> Result<Vec<u8>, CryptoError>;

    /// Decrypts what `encrypt` returned with the same key.
    fn decrypt(&self, key: Vec<u8>, encrypted: Vec<u8>) -> Result<Vec<u8>, CryptoError>;

    /// Decrypts what `encrypt` returned for text.
    fn decrypt_text(&self, key: Vec<u8>, encrypted: Vec<u8>) -> Result<String, CryptoError>;

    /// Returns a random UUID, version 4, in lowercase.
    fn random_uuid(&self) -> Result<String, CryptoError>;

    /// Returns `length` bytes from the operating system's secure random
    /// source, at most 1 MiB in one call.
    fn random_bytes(&self, length: u32) -> Result<Vec<u8>, CryptoError>;
}

/// A hash function.
#[crosstive::enumeration]
pub enum DigestAlgorithm {
    /// SHA-256: 32-byte digest.
    Sha256,
    /// SHA-384: 48-byte digest.
    Sha384,
    /// SHA-512: 64-byte digest.
    Sha512,
    /// SHA-1: 20-byte digest. Broken: only for a service that asks for it.
    Sha1,
    /// MD5: 16-byte digest. Broken: only for a service that asks for it.
    Md5,
}

/// Why a Crypto operation failed.
#[crosstive::error]
pub enum CryptoError {
    /// The requested length is above the limit for one call.
    TooLarge {
        /// Largest length one call accepts.
        max: u32,
    },
    /// The key of `encrypt` or `decrypt` does not have 16 or 32 bytes.
    InvalidInput {
        /// Which value, and why.
        message: String,
    },
    /// The data is not what `encrypt` returned with this key, or it was
    /// changed.
    DecryptionFailed,
    /// The operating system could not provide random bytes.
    Failed {
        /// What the operating system reported.
        message: String,
    },
}
