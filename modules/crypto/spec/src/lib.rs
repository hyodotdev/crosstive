//! Spec of the Crypto module.

/// Hashing and secure random bytes, implemented in Rust.
#[crosstive::module(name = "Crypto", kind = "rust")]
pub trait Crypto {
    /// Returns the digest of `data`.
    fn digest(&self, algorithm: DigestAlgorithm, data: Vec<u8>) -> Vec<u8>;

    /// Returns `length` bytes from the operating system's secure random
    /// source.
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
}

/// Why a Crypto operation failed.
#[crosstive::error]
pub enum CryptoError {
    /// The requested length is above the limit for one call.
    LengthTooLarge {
        /// Largest length one call accepts.
        max: u32,
    },
    /// The operating system could not provide random bytes.
    RandomUnavailable {
        /// What the operating system reported.
        message: String,
    },
}
