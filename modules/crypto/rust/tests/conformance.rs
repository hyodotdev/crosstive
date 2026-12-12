//! Runs the Crypto conformance suite against the Rust implementation.

use crosstive::{Context, Create};
use crosstive_conformance::{Outcome, Value, bytes, bytes_arg, json};
use crosstive_crypto::Implementation;
use crosstive_crypto::spec::{Crypto, CryptoError, DigestAlgorithm};

fn error(error: CryptoError) -> Value {
    match error {
        CryptoError::LengthTooLarge { max } => json!({"code": "length-too-large", "max": max}),
        CryptoError::RandomUnavailable { message } => {
            json!({"code": "random-unavailable", "message": message})
        }
    }
}

fn call(crypto: &Implementation, member: &str, args: &[Value]) -> Outcome {
    match member {
        "digest" => {
            let algorithm = match args[0].as_str() {
                Some("sha256") => DigestAlgorithm::Sha256,
                Some("sha384") => DigestAlgorithm::Sha384,
                Some("sha512") => DigestAlgorithm::Sha512,
                other => panic!("the suite names an unknown algorithm: {other:?}"),
            };
            Ok(bytes(&crypto.digest(algorithm, bytes_arg(&args[1]))))
        }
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
