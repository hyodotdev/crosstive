//! Behavior of the FileSystem implementation, one test or more per member.

use std::fs;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::pin;
use std::task::{Context as TaskContext, Poll, Waker};

use crosstive::{Context, Create};
use crosstive_file_system::Implementation;
use crosstive_file_system::spec::{FileSystem, FileSystemError};

/// The module over an empty directory for the test named `name`.
fn open(name: &str) -> Implementation {
    let directory = Path::new(env!("CARGO_TARGET_TMPDIR"))
        .join("file system")
        .join(name);
    let _ = fs::remove_dir_all(&directory);
    Implementation::create(&Context::new(
        directory.join("data"),
        directory.join("cache"),
    ))
    .expect("the module is created")
}

/// Returns the output of a future that never waits.
fn ready<T>(future: impl Future<Output = T>) -> T {
    match pin!(future).poll(&mut TaskContext::from_waker(Waker::noop())) {
        Poll::Ready(output) => output,
        Poll::Pending => panic!("the future waited"),
    }
}

#[test]
fn directories_are_encoded_uris_that_exist() {
    let files = open("directories");
    let documents = files.document_directory();
    let cache = files.cache_directory();
    assert!(documents.starts_with("file:///") && documents.ends_with("/files/"));
    assert!(documents.contains("file%20system"), "{documents}");
    assert_ne!(documents, cache);
    let info = ready(files.info(documents)).unwrap().unwrap();
    assert!(info.is_directory);
    assert_eq!(info.size, 0.0);
}

#[test]
fn text_and_bytes_are_read_back() {
    let files = open("read_write");
    let uri = files.document_directory() + "note.txt";
    ready(files.write_text(uri.clone(), "héllo".into())).unwrap();
    assert_eq!(ready(files.read_text(uri.clone())).unwrap(), "héllo");
    assert_eq!(ready(files.read_bytes(uri.clone())).unwrap().len(), 6);
    let info = ready(files.info(uri.clone())).unwrap().unwrap();
    assert!(!info.is_directory);
    assert_eq!(info.size, 6.0);
    assert!(info.modified_at.unwrap() > 1.0e12);

    ready(files.write_bytes(uri.clone(), vec![0xff, 0xfe])).unwrap();
    assert_eq!(ready(files.read_bytes(uri.clone())).unwrap(), [0xff, 0xfe]);
    assert_eq!(ready(files.read_text(uri)), Err(FileSystemError::NotText));
}

#[test]
fn a_missing_file_is_nothing_or_not_found() {
    let files = open("missing");
    let uri = files.document_directory() + "none.txt";
    assert_eq!(ready(files.info(uri.clone())).unwrap(), None);
    assert_eq!(
        ready(files.read_text(uri.clone())),
        Err(FileSystemError::NotFound)
    );
    assert_eq!(
        ready(files.list(uri.clone())),
        Err(FileSystemError::NotFound)
    );
    // Writing does not create the directory above the file.
    let deep = files.document_directory() + "a/b.txt";
    assert_eq!(
        ready(files.write_text(deep, String::new())),
        Err(FileSystemError::NotFound)
    );
    ready(files.remove(uri.clone())).unwrap();
    // A file has nothing below it.
    ready(files.write_text(uri.clone(), String::new())).unwrap();
    assert_eq!(ready(files.info(uri + "/below")).unwrap(), None);
}

#[test]
fn directories_are_made_listed_and_removed() {
    let files = open("directories_made");
    let root = files.cache_directory();
    ready(files.make_directory(root.clone() + "a/b")).unwrap();
    ready(files.make_directory(root.clone() + "a/b")).unwrap();
    ready(files.write_text(root.clone() + "a/z.txt", "z".into())).unwrap();
    assert_eq!(
        ready(files.list(root.clone() + "a")).unwrap(),
        ["b", "z.txt"]
    );
    ready(files.remove(root.clone() + "a")).unwrap();
    assert_eq!(ready(files.info(root + "a")).unwrap(), None);
}

#[test]
fn copy_and_rename_replace_the_target() {
    let files = open("copy_rename");
    let root = files.document_directory();
    let (a, b) = (root.clone() + "a.txt", root.clone() + "b.txt");
    ready(files.write_text(a.clone(), "a".into())).unwrap();
    ready(files.write_text(b.clone(), "b".into())).unwrap();
    ready(files.copy(a.clone(), b.clone())).unwrap();
    assert_eq!(ready(files.read_text(b.clone())).unwrap(), "a");
    ready(files.write_text(a.clone(), "new".into())).unwrap();
    ready(files.rename(a.clone(), b.clone())).unwrap();
    assert_eq!(ready(files.read_text(b)).unwrap(), "new");
    assert_eq!(ready(files.info(a)).unwrap(), None);
}

#[test]
fn copying_a_file_onto_itself_keeps_it() {
    let files = open("copy_same");
    let root = files.document_directory();
    let file = root.clone() + "same.txt";
    ready(files.write_text(file.clone(), "kept".into())).unwrap();
    ready(files.copy(file.clone(), file.clone())).unwrap();
    assert_eq!(ready(files.read_text(file.clone())).unwrap(), "kept");

    let directory = PathBuf::from(root.trim_start_matches("file://").replace("%20", " "));
    fs::hard_link(directory.join("same.txt"), directory.join("hard.txt")).unwrap();
    ready(files.copy(file.clone(), root.clone() + "hard.txt")).unwrap();
    assert_eq!(ready(files.read_text(file.clone())).unwrap(), "kept");
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(directory.join("same.txt"), directory.join("link.txt")).unwrap();
        ready(files.copy(root.clone() + "link.txt", file.clone())).unwrap();
        assert_eq!(ready(files.read_text(file)).unwrap(), "kept");
    }
}

#[test]
fn a_plain_path_works_and_other_uris_do_not() {
    let files = open("uris");
    let uri = files.document_directory() + "p.txt";
    ready(files.write_text(uri.clone(), "p".into())).unwrap();
    let plain = uri.trim_start_matches("file://").replace("%20", " ");
    assert_eq!(ready(files.read_text(plain)).unwrap(), "p");
    for bad in [
        "https://example.com/a",
        "relative.txt",
        "file://%zz",
        "file://host",
    ] {
        assert!(
            matches!(
                ready(files.read_text(bad.into())),
                Err(FileSystemError::InvalidInput { .. })
            ),
            "{bad}"
        );
    }
}
