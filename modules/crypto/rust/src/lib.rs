//! Rust implementation of the Crypto module.

use crosstive::{Context, Create};
use sha2::{Digest, Sha256, Sha384, Sha512};

pub use crosstive_crypto_spec as spec;
use spec::{Crypto, CryptoError, DigestAlgorithm};

crosstive::glue!();

/// Largest length one `random_bytes` call accepts: 1 MiB.
pub const MAX_RANDOM_BYTES: u32 = 1024 * 1024;

pub struct Implementation;

impl Create for Implementation {
    fn create(_context: &Context) -> Result<Self, String> {
        Ok(Self)
    }
}

impl Crypto for Implementation {
    fn digest(&self, algorithm: DigestAlgorithm, data: Vec<u8>) -> Vec<u8> {
        match algorithm {
            DigestAlgorithm::Sha256 => Sha256::digest(&data).to_vec(),
            DigestAlgorithm::Sha384 => Sha384::digest(&data).to_vec(),
            DigestAlgorithm::Sha512 => Sha512::digest(&data).to_vec(),
        }
    }

    fn random_bytes(&self, length: u32) -> Result<Vec<u8>, CryptoError> {
        if length > MAX_RANDOM_BYTES {
            return Err(CryptoError::LengthTooLarge {
                max: MAX_RANDOM_BYTES,
            });
        }
        let mut bytes = vec![0; length as usize];
        getrandom::fill(&mut bytes).map_err(|error| CryptoError::RandomUnavailable {
            message: error.to_string(),
        })?;
        Ok(bytes)
    }
}
