//! Behavior of the Kv implementation, one test or more per member.

use std::fs::{self, OpenOptions};
use std::future::Future;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::pin::pin;
use std::task::{Context as TaskContext, Poll, Waker};

use crosstive::{Context, Create};
use crosstive_kv::Implementation;
use crosstive_kv::spec::{Kv, KvError};

/// An empty data directory for the test named `name`.
fn data_dir(name: &str) -> PathBuf {
    let directory = Path::new(env!("CARGO_TARGET_TMPDIR")).join("kv").join(name);
    let _ = fs::remove_dir_all(&directory);
    directory
}

fn open(data_dir: &Path) -> Implementation {
    Implementation::create(&Context::new(data_dir, data_dir.join("cache")))
        .expect("the module is created")
}

fn log(data_dir: &Path) -> PathBuf {
    data_dir.join("kv").join("data.log")
}

/// Returns the output of a future that never waits.
fn ready<T>(future: impl Future<Output = T>) -> T {
    match pin!(future).poll(&mut TaskContext::from_waker(Waker::noop())) {
        Poll::Ready(output) => output,
        Poll::Pending => panic!("the future waited"),
    }
}

#[test]
fn get_returns_nothing_for_a_missing_key() {
    let kv = open(&data_dir("get_missing"));
    assert_eq!(kv.get("missing".into()), Ok(None));
}

#[test]
fn set_stores_and_replaces_a_value() {
    let kv = open(&data_dir("set"));
    kv.set("name".into(), "하나 🌱".into()).unwrap();
    assert_eq!(kv.get("name".into()), Ok(Some("하나 🌱".into())));
    kv.set("name".into(), String::new()).unwrap();
    assert_eq!(kv.get("name".into()), Ok(Some(String::new())));
}

#[test]
fn remove_reports_whether_a_value_was_removed() {
    let kv = open(&data_dir("remove"));
    kv.set("a".into(), "1".into()).unwrap();
    assert_eq!(kv.remove("a".into()), Ok(true));
    assert_eq!(kv.remove("a".into()), Ok(false));
    assert_eq!(kv.get("a".into()), Ok(None));
}

#[test]
fn keys_lists_every_stored_key() {
    let kv = open(&data_dir("keys"));
    assert_eq!(kv.keys(), Ok(vec![]));
    kv.set("a".into(), "1".into()).unwrap();
    kv.set("b".into(), "2".into()).unwrap();
    kv.remove("a".into()).unwrap();
    kv.set("c".into(), "3".into()).unwrap();
    let mut keys = kv.keys().unwrap();
    keys.sort();
    assert_eq!(keys, ["b", "c"]);
}

#[test]
fn clear_removes_every_key() {
    let directory = data_dir("clear");
    let kv = open(&directory);
    kv.set("a".into(), "1".into()).unwrap();
    kv.clear().unwrap();
    assert_eq!(kv.keys(), Ok(vec![]));
    assert_eq!(open(&directory).keys(), Ok(vec![]));
}

#[test]
fn values_survive_a_restart() {
    let directory = data_dir("restart");
    let kv = open(&directory);
    kv.set("a".into(), "1".into()).unwrap();
    kv.set("b".into(), "2".into()).unwrap();
    kv.set("a".into(), "3".into()).unwrap();
    kv.remove("b".into()).unwrap();
    drop(kv);

    let kv = open(&directory);
    assert_eq!(kv.get("a".into()), Ok(Some("3".into())));
    assert_eq!(kv.get("b".into()), Ok(None));
    assert_eq!(kv.keys(), Ok(vec!["a".into()]));
}

#[test]
fn compact_drops_stale_records_and_keeps_values() {
    let directory = data_dir("compact");
    let kv = open(&directory);
    for round in 0..100 {
        kv.set("counter".into(), round.to_string()).unwrap();
    }
    kv.set("gone".into(), "x".into()).unwrap();
    kv.remove("gone".into()).unwrap();
    let before = fs::metadata(log(&directory)).unwrap().len();

    let report = ready(kv.compact()).unwrap();
    let after = fs::metadata(log(&directory)).unwrap().len();
    assert_eq!(report.live_keys, 1);
    assert_eq!(report.freed_bytes, (before - after) as f64);
    assert!(report.freed_bytes > 0.0);
    assert_eq!(ready(kv.compact()).unwrap().freed_bytes, 0.0);

    kv.set("after".into(), "1".into()).unwrap();
    drop(kv);
    let kv = open(&directory);
    assert_eq!(kv.get("counter".into()), Ok(Some("99".into())));
    assert_eq!(kv.get("after".into()), Ok(Some("1".into())));
}

#[test]
fn a_large_stale_file_is_compacted_when_it_opens() {
    let directory = data_dir("compact_on_open");
    let kv = open(&directory);
    let value = "v".repeat(1024);
    for _ in 0..100 {
        kv.set("key".into(), value.clone()).unwrap();
    }
    drop(kv);
    assert!(fs::metadata(log(&directory)).unwrap().len() > 100 * 1024);

    let kv = open(&directory);
    assert_eq!(kv.get("key".into()), Ok(Some(value)));
    assert!(fs::metadata(log(&directory)).unwrap().len() < 2 * 1024);
}

#[test]
fn a_file_that_cannot_be_compacted_still_opens() {
    let directory = data_dir("no_room_to_compact");
    let kv = open(&directory);
    let value = "v".repeat(1024);
    for _ in 0..100 {
        kv.set("key".into(), value.clone()).unwrap();
    }
    drop(kv);
    // A directory in the place of the new file fails like a full disk.
    fs::create_dir(log(&directory).with_extension("log.tmp")).unwrap();

    let kv = open(&directory);
    assert_eq!(kv.get("key".into()), Ok(Some(value)));
    kv.set("after".into(), "1".into()).unwrap();
    assert_eq!(kv.get("after".into()), Ok(Some("1".into())));
}

#[test]
fn an_unfinished_append_is_cut_off() {
    let directory = data_dir("torn");
    let kv = open(&directory);
    kv.set("a".into(), "1".into()).unwrap();
    drop(kv);
    let complete = fs::metadata(log(&directory)).unwrap().len();
    // The first seven bytes of a record: less than its header.
    OpenOptions::new()
        .append(true)
        .open(log(&directory))
        .unwrap()
        .write_all(&[1, 2, 3, 4, 5, 0, 0])
        .unwrap();

    let kv = open(&directory);
    assert_eq!(kv.get("a".into()), Ok(Some("1".into())));
    assert_eq!(fs::metadata(log(&directory)).unwrap().len(), complete);
    kv.set("b".into(), "2".into()).unwrap();
    drop(kv);
    assert_eq!(open(&directory).get("b".into()), Ok(Some("2".into())));
}

#[test]
fn zeros_after_the_last_record_are_cut_off() {
    let directory = data_dir("zeros");
    let kv = open(&directory);
    kv.set("a".into(), "1".into()).unwrap();
    drop(kv);
    let mut data = fs::read(log(&directory)).unwrap();
    let complete = data.len() as u64;
    data.extend([0; 300]);
    fs::write(log(&directory), data).unwrap();

    let kv = open(&directory);
    assert_eq!(kv.get("a".into()), Ok(Some("1".into())));
    assert_eq!(fs::metadata(log(&directory)).unwrap().len(), complete);
}

#[test]
fn a_damaged_record_is_reported_and_clear_recovers() {
    let directory = data_dir("damaged");
    let kv = open(&directory);
    kv.set("a".into(), "1".into()).unwrap();
    drop(kv);
    let mut data = fs::read(log(&directory)).unwrap();
    *data.last_mut().unwrap() ^= 0xFF;
    fs::write(log(&directory), data).unwrap();

    let kv = open(&directory);
    assert_eq!(kv.get("a".into()), Err(KvError::Unreadable));
    assert_eq!(kv.set("a".into(), "2".into()), Err(KvError::Unreadable));
    assert_eq!(kv.keys(), Err(KvError::Unreadable));
    assert_eq!(ready(kv.compact()), Err(KvError::Unreadable));

    kv.clear().unwrap();
    assert_eq!(kv.get("a".into()), Ok(None));
    kv.set("a".into(), "2".into()).unwrap();
    drop(kv);
    assert_eq!(open(&directory).get("a".into()), Ok(Some("2".into())));
}

#[test]
fn a_file_that_is_not_kv_data_is_reported() {
    let directory = data_dir("foreign");
    fs::create_dir_all(directory.join("kv")).unwrap();
    fs::write(log(&directory), b"not kv data").unwrap();
    assert_eq!(open(&directory).keys(), Err(KvError::Unreadable));
}

#[test]
fn a_directory_that_cannot_be_created_is_an_io_error() {
    let directory = data_dir("blocked");
    fs::create_dir_all(&directory).unwrap();
    // A file where the `kv` directory should be.
    fs::write(directory.join("kv"), b"").unwrap();
    assert!(matches!(
        open(&directory).set("a".into(), "1".into()),
        Err(KvError::Failed { .. })
    ));
}
