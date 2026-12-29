//! Behavior of the Zip implementation, one test or more per member.

use std::fs;
use std::future::Future;
use std::path::{Path, PathBuf};
use std::pin::pin;
use std::sync::{Arc, Mutex};
use std::task::{Context as TaskContext, Poll, Waker};

use crosstive::{Context, Create, Emitter, files};
use crosstive_zip::Implementation;
use crosstive_zip::spec::{PackOptions, UnpackOptions, Zip, ZipError};

/// Returns the output of a future that never waits.
fn ready<T>(future: impl Future<Output = T>) -> T {
    match pin!(future).poll(&mut TaskContext::from_waker(Waker::noop())) {
        Poll::Ready(output) => output,
        Poll::Pending => panic!("the future waited"),
    }
}

/// The module and an empty directory for the test named `name`, with two files in `album`.
fn open(name: &str) -> (Implementation, PathBuf) {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR"))
        .join("zip files")
        .join(name);
    let _ = fs::remove_dir_all(&folder);
    fs::create_dir_all(folder.join("album/süd")).unwrap();
    fs::write(folder.join("album/list.txt"), "beach\n".repeat(1000)).unwrap();
    fs::write(folder.join("album/süd/one.bin"), [0, 159, 146, 150]).unwrap();
    let module = Implementation::create(&Context::new(folder.clone(), folder.clone())).unwrap();
    (module, folder)
}

fn names(module: &Implementation, zip: &str) -> Vec<String> {
    let entries = ready(module.list(zip.to_owned())).unwrap();
    entries.into_iter().map(|entry| entry.name).collect()
}

fn locked(password: &str) -> Option<UnpackOptions> {
    Some(UnpackOptions {
        password: Some(password.to_owned()),
        max_bytes: None,
    })
}

#[test]
fn a_directory_comes_back_as_it_was() {
    let (module, folder) = open("back");
    let zip = files::uri(&folder.join("album.zip"));
    let album = files::uri(&folder.join("album"));
    ready(module.pack(vec![album.clone()], zip.clone(), None)).unwrap();
    assert_eq!(
        names(&module, &zip),
        ["album", "album/list.txt", "album/süd", "album/süd/one.bin"]
    );
    let entries = ready(module.list(zip.clone())).unwrap();
    assert!(entries[0].is_directory && !entries[1].is_directory);
    assert_eq!(entries[1].size, 6000.0);
    assert!(entries[1].compressed_size < 200.0);

    let there = folder.join("there/deep");
    ready(module.unpack(zip.clone(), files::uri(&there), None)).unwrap();
    assert_eq!(
        fs::read(there.join("album/süd/one.bin")).unwrap(),
        [0, 159, 146, 150]
    );
    assert_eq!(
        fs::read_to_string(there.join("album/list.txt")).unwrap(),
        "beach\n".repeat(1000)
    );
    assert_eq!(
        ready(module.read(zip.clone(), "album/süd/one.bin".into(), None)).unwrap(),
        [0, 159, 146, 150]
    );
    assert!(matches!(
        ready(module.read(zip, "one.bin".into(), None)),
        Err(ZipError::NotFound)
    ));
}

#[test]
fn a_directory_with_a_slash_gives_what_is_in_it_and_never_the_zip_itself() {
    let (module, folder) = open("slash");
    let album = files::uri(&folder.join("album")) + "/";
    let zip = files::uri(&folder.join("album/all.zip"));
    for _ in 0..2 {
        ready(module.pack(vec![album.clone()], zip.clone(), None)).unwrap();
        assert_eq!(names(&module, &zip), ["list.txt", "süd", "süd/one.bin"]);
    }
}

#[test]
fn what_an_ended_pack_left_is_not_packed() {
    let (module, folder) = open("left");
    let zip = files::uri(&folder.join("album/album.zip"));
    fs::write(folder.join("album/album.zip.part"), "half").unwrap();
    let album = format!("{}/", files::uri(&folder.join("album")));
    ready(module.pack(vec![album], zip.clone(), None)).unwrap();
    assert_eq!(names(&module, &zip), ["list.txt", "süd", "süd/one.bin"]);
}

#[test]
fn packs_to_the_same_file_take_turns() {
    let (module, folder) = open("turns");
    let zip = files::uri(&folder.join("album.zip"));
    let album = files::uri(&folder.join("album")) + "/";
    std::thread::scope(|scope| {
        for _ in 0..8 {
            scope.spawn(|| {
                ready(module.pack(vec![album.clone()], zip.clone(), None)).unwrap();
                assert_eq!(names(&module, &zip), ["list.txt", "süd", "süd/one.bin"]);
            });
        }
    });
}

#[test]
fn a_password_locks_the_files() {
    let (module, folder) = open("password");
    let zip = files::uri(&folder.join("album.zip"));
    let list = files::uri(&folder.join("album/list.txt"));
    let options = PackOptions {
        password: Some("sésame".into()),
        level: Some(0),
    };
    ready(module.pack(vec![list], zip.clone(), Some(options))).unwrap();
    let entries = ready(module.list(zip.clone())).unwrap();
    assert!(entries[0].encrypted);
    let there = files::uri(&folder.join("there"));
    for options in [None, locked("sesame")] {
        assert!(matches!(
            ready(module.unpack(zip.clone(), there.clone(), options)),
            Err(ZipError::WrongPassword)
        ));
    }
    ready(module.unpack(zip.clone(), there, locked("sésame"))).unwrap();
    assert!(folder.join("there/list.txt").exists());
    let bytes = ready(module.read(zip, "list.txt".into(), Some("sésame".into()))).unwrap();
    assert_eq!(bytes.len(), 6000);
}

#[test]
fn a_limit_stops_what_is_too_large() {
    let (module, folder) = open("limit");
    let zip = files::uri(&folder.join("album.zip"));
    let list = files::uri(&folder.join("album/list.txt"));
    ready(module.pack(vec![list], zip.clone(), None)).unwrap();
    let limited = |max_bytes| {
        let options = UnpackOptions {
            password: None,
            max_bytes: Some(max_bytes),
        };
        let there = files::uri(&folder.join("there"));
        ready(module.unpack(zip.clone(), there, Some(options)))
    };
    assert!(matches!(limited(5999.0), Err(ZipError::TooLarge)));
    limited(6000.0).unwrap();
}

#[test]
fn a_file_larger_than_its_size_says_is_not_read() {
    let (module, folder) = open("bigger");
    let path = folder.join("album.zip");
    let zip = files::uri(&path);
    let list = files::uri(&folder.join("album/list.txt"));
    ready(module.pack(vec![list], zip.clone(), None)).unwrap();
    // The ZIP file says 100 bytes, in both places that name the size, and holds 6000.
    let mut bytes = fs::read(&path).unwrap();
    let size = 6000_u32.to_le_bytes();
    let places: Vec<usize> = (0..bytes.len() - 4)
        .filter(|&at| bytes[at..at + 4] == size)
        .collect();
    assert_eq!(places.len(), 2);
    for at in places {
        bytes[at..at + 4].copy_from_slice(&100_u32.to_le_bytes());
    }
    fs::write(&path, bytes).unwrap();
    assert_eq!(ready(module.list(zip.clone())).unwrap()[0].size, 100.0);
    assert!(matches!(
        ready(module.read(zip, "list.txt".to_owned(), None)),
        Err(ZipError::Unreadable)
    ));
}

#[test]
fn a_name_that_leads_outside_is_refused() {
    let (module, folder) = open("outside");
    let zip = folder.join("evil.zip");
    let mut writer = zip::ZipWriter::new(fs::File::create(&zip).unwrap());
    let options = zip::write::SimpleFileOptions::default();
    writer.start_file("../../outside.txt", options).unwrap();
    writer.finish().unwrap();
    let there = files::uri(&folder.join("there/deep"));
    assert!(matches!(
        ready(module.unpack(files::uri(&zip), there, None)),
        Err(ZipError::Unreadable)
    ));
    assert!(!folder.join("outside.txt").exists());
}

#[test]
fn failures_are_told_apart_and_leave_the_old_file() {
    let (module, folder) = open("failures");
    let list = files::uri(&folder.join("album/list.txt"));
    let missing = files::uri(&folder.join("missing"));
    assert!(matches!(
        ready(module.list(missing.clone())),
        Err(ZipError::NotFound)
    ));
    assert!(matches!(
        ready(module.list(list.clone())),
        Err(ZipError::Unreadable)
    ));
    assert!(matches!(
        ready(module.list("https://example.com/a.zip".into())),
        Err(ZipError::InvalidInput { .. })
    ));
    let zip = files::uri(&folder.join("album.zip"));
    ready(module.pack(vec![list], zip.clone(), None)).unwrap();
    assert!(matches!(
        ready(module.pack(vec![missing], zip.clone(), None)),
        Err(ZipError::NotFound)
    ));
    assert_eq!(names(&module, &zip), ["list.txt"]);

    let twice = files::uri(&folder.join("album/list.txt"));
    assert!(matches!(
        ready(module.pack(vec![twice.clone(), twice], zip.clone(), None)),
        Err(ZipError::Failed { .. })
    ));

    // A ZIP file with a damaged middle.
    let mut bytes = fs::read(folder.join("album.zip")).unwrap();
    for byte in &mut bytes[40..60] {
        *byte = !*byte;
    }
    fs::write(folder.join("album.zip"), bytes).unwrap();
    let there = files::uri(&folder.join("there"));
    assert!(matches!(
        ready(module.unpack(zip, there, None)),
        Err(ZipError::Unreadable)
    ));
}

#[test]
fn progress_ends_at_the_total() {
    let (module, folder) = open("progress");
    let seen = Arc::new(Mutex::new(Vec::new()));
    let subscription = module.progressed(Emitter::new({
        let seen = Arc::clone(&seen);
        move |progress| seen.lock().unwrap().push(progress)
    }));
    let zip = files::uri(&folder.join("album.zip"));
    let album = files::uri(&folder.join("album"));
    ready(module.pack(vec![album], zip.clone(), None)).unwrap();
    drop(subscription);
    ready(module.unpack(zip.clone(), files::uri(&folder.join("there")), None)).unwrap();
    let seen = seen.lock().unwrap();
    let last = seen.last().unwrap();
    assert_eq!(
        (last.uri.as_str(), last.bytes, last.total),
        (zip.as_str(), 6004.0, 6004.0)
    );
}
