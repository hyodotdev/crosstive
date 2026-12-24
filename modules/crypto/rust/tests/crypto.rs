//! Behavior of the Crypto implementation, one test or more per member.

use crosstive::{Context, Create};
use crosstive_crypto::spec::{Crypto, CryptoError, DigestAlgorithm};
use crosstive_crypto::{Implementation, MAX_RANDOM_BYTES};

fn crypto() -> Implementation {
    Implementation::create(&Context::new("unused", "unused")).expect("the module is created")
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
}

#[test]
fn digest_matches_the_fips_180_test_vectors() {
    let crypto = crypto();
    let digest = |algorithm, data: &[u8]| hex(&crypto.digest(algorithm, data.to_vec()));

    assert_eq!(
        digest(DigestAlgorithm::Sha256, b"abc"),
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    assert_eq!(
        digest(DigestAlgorithm::Sha256, b""),
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    assert_eq!(
        digest(DigestAlgorithm::Sha384, b"abc"),
        "cb00753f45a35e8bb5a03d699ac65007272c32ab0eded1631a8b605a43ff5bed\
         8086072ba1e7cc2358baeca134c825a7"
    );
    assert_eq!(
        digest(DigestAlgorithm::Sha512, b"abc"),
        "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a\
         2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f"
    );
}

#[test]
fn random_bytes_returns_the_requested_length() {
    let crypto = crypto();
    assert_eq!(crypto.random_bytes(0), Ok(vec![]));
    assert_eq!(crypto.random_bytes(32).unwrap().len(), 32);
    assert_eq!(
        crypto.random_bytes(MAX_RANDOM_BYTES).unwrap().len(),
        MAX_RANDOM_BYTES as usize
    );
}

#[test]
fn random_bytes_differ_between_calls() {
    let crypto = crypto();
    assert_ne!(crypto.random_bytes(32), crypto.random_bytes(32));
}

#[test]
fn random_bytes_rejects_a_length_above_the_limit() {
    assert_eq!(
        crypto().random_bytes(MAX_RANDOM_BYTES + 1),
        Err(CryptoError::LengthTooLarge {
            max: MAX_RANDOM_BYTES
        })
    );
}

#[test]
fn encrypt_uses_a_new_nonce_for_each_call() {
    let crypto = crypto();
    let encrypt = || crypto.encrypt(vec![0; 32], b"same".to_vec()).unwrap();
    assert_ne!(encrypt()[..12], encrypt()[..12]);
}

#[test]
fn random_uuid_is_version_4() {
    let uuid = crypto().random_uuid().unwrap();
    let parts: Vec<_> = uuid.split('-').collect();
    assert_eq!(
        parts.iter().map(|part| part.len()).collect::<Vec<_>>(),
        [8, 4, 4, 4, 12]
    );
    assert!(parts[2].starts_with('4'), "{uuid}");
    assert!(parts[3].starts_with(['8', '9', 'a', 'b']), "{uuid}");
}
