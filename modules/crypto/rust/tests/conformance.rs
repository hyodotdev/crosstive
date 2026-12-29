//! Runs the Crypto conformance suite against the Rust implementation.

use crosstive::{Context, Create};
use crosstive_conformance::{Outcome, Value, bytes, bytes_arg, json};
use crosstive_crypto::Implementation;
use crosstive_crypto::spec::{Crypto, CryptoError, DigestAlgorithm};

fn error(error: CryptoError) -> Value {
    match error {
        CryptoError::TooLarge { max } => json!({"code": "too-large", "max": max}),
        CryptoError::InvalidInput { message } => {
            json!({"code": "invalid-input", "message": message})
        }
        CryptoError::DecryptionFailed => json!({"code": "decryption-failed"}),
        CryptoError::Failed { message } => {
            json!({"code": "failed", "message": message})
        }
    }
}

fn algorithm(arg: &Value) -> DigestAlgorithm {
    match arg.as_str() {
        Some("sha256") => DigestAlgorithm::Sha256,
        Some("sha384") => DigestAlgorithm::Sha384,
        Some("sha512") => DigestAlgorithm::Sha512,
        Some("sha1") => DigestAlgorithm::Sha1,
        Some("md5") => DigestAlgorithm::Md5,
        other => panic!("the suite names an unknown algorithm: {other:?}"),
    }
}

fn call(crypto: &Implementation, member: &str, args: &[Value]) -> Outcome {
    match member {
        "digest" => Ok(bytes(
            &crypto.digest(algorithm(&args[0]), bytes_arg(&args[1])),
        )),
        "hmac" => Ok(bytes(&crypto.hmac(
            algorithm(&args[0]),
            bytes_arg(&args[1]),
            bytes_arg(&args[2]),
        ))),
        "encrypt" => crypto
            .encrypt(bytes_arg(&args[0]), bytes_arg(&args[1]))
            .map(|encrypted| bytes(&encrypted))
            .map_err(error),
        "decrypt" => crypto
            .decrypt(bytes_arg(&args[0]), bytes_arg(&args[1]))
            .map(|data| bytes(&data))
            .map_err(error),
        "decryptText" => crypto
            .decrypt_text(bytes_arg(&args[0]), bytes_arg(&args[1]))
            .map(Value::from)
            .map_err(error),
        "randomUuid" => crypto.random_uuid().map(Value::from).map_err(error),
        "randomBytes" => {
            let length = args[0].as_u64().expect("a length") as u32;
            crypto
                .random_bytes(length)
                .map(|random| bytes(&random))
                .map_err(error)
        }
        other => panic!("the suite calls an unknown member: {other}"),
    }
}

#[test]
fn crypto_conforms() {
    let crypto =
        Implementation::create(&Context::new("unused", "unused")).expect("the module is created");
    crosstive_conformance::run("Crypto", |member, args| call(&crypto, member, args));
}
