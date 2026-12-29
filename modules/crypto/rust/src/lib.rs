//! Rust implementation of the Crypto module.

use aes_gcm::aead::consts::U12;
use aes_gcm::aead::{Aead, AeadCore, KeyInit};
use aes_gcm::{Aes128Gcm, Aes256Gcm};
use crosstive::{Context, Create};
use hmac::{Hmac, Mac};
use md5::Md5;
use sha1::Sha1;
use sha2::{Digest, Sha256, Sha384, Sha512};

pub use crosstive_crypto_spec as spec;
use spec::{Crypto, CryptoError, DigestAlgorithm};

crosstive::glue!();

/// Largest length one `random_bytes` call accepts: 1 MiB.
pub const MAX_RANDOM_BYTES: u32 = 1024 * 1024;

/// Length of the nonce `encrypt` puts first.
const NONCE_BYTES: usize = 12;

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
            DigestAlgorithm::Sha1 => Sha1::digest(&data).to_vec(),
            DigestAlgorithm::Md5 => Md5::digest(&data).to_vec(),
        }
    }

    fn hmac(&self, algorithm: DigestAlgorithm, key: Vec<u8>, data: Vec<u8>) -> Vec<u8> {
        match algorithm {
            DigestAlgorithm::Sha256 => mac::<Hmac<Sha256>>(&key, &data),
            DigestAlgorithm::Sha384 => mac::<Hmac<Sha384>>(&key, &data),
            DigestAlgorithm::Sha512 => mac::<Hmac<Sha512>>(&key, &data),
            DigestAlgorithm::Sha1 => mac::<Hmac<Sha1>>(&key, &data),
            DigestAlgorithm::Md5 => mac::<Hmac<Md5>>(&key, &data),
        }
    }

    fn encrypt(&self, key: Vec<u8>, data: Vec<u8>) -> Result<Vec<u8>, CryptoError> {
        let nonce: [u8; NONCE_BYTES] = random()?;
        let sealed = match key.len() {
            16 => seal::<Aes128Gcm>(&key, &nonce, &data),
            32 => seal::<Aes256Gcm>(&key, &nonce, &data),
            length => return Err(wrong_key(length)),
        };
        Ok([nonce.as_slice(), &sealed].concat())
    }

    fn decrypt(&self, key: Vec<u8>, encrypted: Vec<u8>) -> Result<Vec<u8>, CryptoError> {
        let open = match key.len() {
            16 => open::<Aes128Gcm>,
            32 => open::<Aes256Gcm>,
            length => return Err(wrong_key(length)),
        };
        encrypted
            .split_first_chunk()
            .and_then(|(nonce, sealed)| open(&key, nonce, sealed))
            .ok_or(CryptoError::DecryptionFailed)
    }

    fn decrypt_text(&self, key: Vec<u8>, encrypted: Vec<u8>) -> Result<String, CryptoError> {
        String::from_utf8(self.decrypt(key, encrypted)?).map_err(|_| CryptoError::DecryptionFailed)
    }

    fn random_uuid(&self) -> Result<String, CryptoError> {
        let mut bytes: [u8; 16] = random()?;
        bytes[6] = bytes[6] & 0x0f | 0x40; // version 4
        bytes[8] = bytes[8] & 0x3f | 0x80; // the variant of RFC 9562
        let hex = format!("{:032x}", u128::from_be_bytes(bytes));
        Ok([
            &hex[..8],
            &hex[8..12],
            &hex[12..16],
            &hex[16..20],
            &hex[20..],
        ]
        .join("-"))
    }

    fn random_bytes(&self, length: u32) -> Result<Vec<u8>, CryptoError> {
        if length > MAX_RANDOM_BYTES {
            return Err(CryptoError::TooLarge {
                max: MAX_RANDOM_BYTES,
            });
        }
        let mut bytes = vec![0; length as usize];
        fill(&mut bytes)?;
        Ok(bytes)
    }
}

fn wrong_key(length: usize) -> CryptoError {
    CryptoError::InvalidInput {
        message: format!("The key has {length} bytes, not 16 or 32."),
    }
}

fn fill(bytes: &mut [u8]) -> Result<(), CryptoError> {
    getrandom::fill(bytes).map_err(|error| CryptoError::Failed {
        message: error.to_string(),
    })
}

fn random<const LENGTH: usize>() -> Result<[u8; LENGTH], CryptoError> {
    let mut bytes = [0; LENGTH];
    fill(&mut bytes)?;
    Ok(bytes)
}

fn mac<M: Mac + KeyInit>(key: &[u8], data: &[u8]) -> Vec<u8> {
    let mut mac = <M as KeyInit>::new_from_slice(key).expect("HMAC takes a key of any length");
    mac.update(data);
    mac.finalize().into_bytes().to_vec()
}

/// AES-GCM with one of its two key lengths.
trait Cipher: Aead + AeadCore<NonceSize = U12> + KeyInit {}
impl Cipher for Aes128Gcm {}
impl Cipher for Aes256Gcm {}

fn seal<C: Cipher>(key: &[u8], nonce: &[u8; NONCE_BYTES], data: &[u8]) -> Vec<u8> {
    let cipher = C::new_from_slice(key).expect("the caller checked the length");
    cipher
        .encrypt(&(*nonce).into(), data)
        .expect("data that fits in memory is under the 64 GiB of AES-GCM")
}

fn open<C: Cipher>(key: &[u8], nonce: &[u8; NONCE_BYTES], sealed: &[u8]) -> Option<Vec<u8>> {
    let cipher = C::new_from_slice(key).ok()?;
    cipher.decrypt(&(*nonce).into(), sealed).ok()
}
