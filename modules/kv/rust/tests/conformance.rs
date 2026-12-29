//! Runs the Kv conformance suite against the Rust implementation.

use std::fs;
use std::future::Future;
use std::path::Path;
use std::pin::pin;
use std::task::{Context as TaskContext, Poll, Waker};

use crosstive::{Context, Create};
use crosstive_conformance::{Outcome, Value, bigint, json, string_arg};
use crosstive_kv::Implementation;
use crosstive_kv::spec::{Kv, KvError};

fn error(error: KvError) -> Value {
    match error {
        KvError::Failed { message } => json!({"code": "failed", "message": message}),
        KvError::Unreadable => json!({"code": "unreadable"}),
    }
}

/// Returns the output of a future that never waits.
fn ready<T>(future: impl Future<Output = T>) -> T {
    match pin!(future).poll(&mut TaskContext::from_waker(Waker::noop())) {
        Poll::Ready(output) => output,
        Poll::Pending => panic!("the future waited"),
    }
}

fn call(kv: &Implementation, member: &str, args: &[Value]) -> Outcome {
    let arg = |index: usize| string_arg(&args[index]);
    match member {
        "get" => kv.get(arg(0)).map(|value| json!(value)),
        "set" => kv.set(arg(0), arg(1)).map(|()| Value::Null),
        "remove" => kv.remove(arg(0)).map(|removed| json!(removed)),
        "keys" => kv.keys().map(|keys| json!(keys)),
        "clear" => kv.clear().map(|()| Value::Null),
        "compact" => ready(kv.compact()).map(|report| {
            json!({
                "freedBytes": bigint(report.freed_bytes),
                "liveKeys": report.live_keys,
            })
        }),
        other => panic!("the suite calls an unknown member: {other}"),
    }
    .map_err(error)
}

#[test]
fn kv_conforms() {
    let data_dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join("kv/conformance");
    let _ = fs::remove_dir_all(&data_dir);
    let kv = Implementation::create(&Context::new(&data_dir, data_dir.join("cache")))
        .expect("the module is created");
    crosstive_conformance::run("Kv", |member, args| call(&kv, member, args));
}
