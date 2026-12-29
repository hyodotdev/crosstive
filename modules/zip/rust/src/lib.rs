//! Rust implementation of the Zip module, on the `zip` crate.

use std::fs::{self, File};
use std::io::{BufReader, BufWriter, Error, ErrorKind, Read, Seek, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::UNIX_EPOCH;

use crosstive::{Context, Create, Emitter, Subscription, files};
use zip::read::ZipFile;
use zip::result::ZipError as Problem;
use zip::write::SimpleFileOptions;
use zip::{AesMode, CompressionMethod, DateTime, ZipArchive, ZipWriter};

pub use crosstive_zip_spec as spec;
use spec::{PackOptions, UnpackOptions, Zip, ZipEntry, ZipError, ZipProgress};

crosstive::glue!();

/// How much is copied before the next `progressed`.
const CHUNK: usize = 256 * 1024;

/// Whoever listens to `progressed`, or nobody.
type Listener = Arc<Mutex<Option<Emitter<ZipProgress>>>>;

pub struct Implementation {
    listener: Listener,
    /// One pack at a time: two to the same file would write into each other's `.part`.
    packing: Mutex<()>,
}

impl Create for Implementation {
    fn create(_: &Context) -> Result<Self, String> {
        Ok(Self {
            listener: Arc::default(),
            packing: Mutex::default(),
        })
    }
}

fn listen(listener: &Listener, emitter: Option<Emitter<ZipProgress>>) {
    *listener.lock().unwrap_or_else(PoisonError::into_inner) = emitter;
}

/// The bytes one call has done.
struct Progress<'a> {
    listener: &'a Listener,
    uri: &'a str,
    bytes: u64,
    total: u64,
    told: u64,
}

impl Progress<'_> {
    fn add(&mut self, count: u64) {
        self.bytes += count;
        // A hundred steps are enough for a bar, however many small files there are.
        if self.bytes < self.total && self.bytes - self.told < self.total / 100 {
            return;
        }
        self.told = self.bytes;
        let listener = self.listener.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(emitter) = listener.as_ref() {
            emitter.emit(ZipProgress {
                uri: self.uri.to_owned(),
                bytes: self.bytes as f64,
                total: self.total as f64,
            });
        }
    }
}

fn path(uri: &str) -> Result<PathBuf, ZipError> {
    files::path(uri).ok_or_else(|| ZipError::InvalidInput {
        message: format!("`{uri}` is not a `file://` URI."),
    })
}

fn failure(error: Error) -> ZipError {
    match error.kind() {
        ErrorKind::NotFound => ZipError::NotFound,
        ErrorKind::PermissionDenied => ZipError::PermissionDenied,
        // What the decompressor reports for damaged bytes.
        ErrorKind::InvalidData | ErrorKind::InvalidInput | ErrorKind::UnexpectedEof => {
            ZipError::Unreadable
        }
        _ => ZipError::Failed {
            message: error.to_string(),
        },
    }
}

fn problem(error: Problem) -> ZipError {
    match error {
        Problem::Io(error) => failure(error),
        Problem::FileNotFound => ZipError::NotFound,
        Problem::InvalidPassword | Problem::UnsupportedArchive(Problem::PASSWORD_REQUIRED) => {
            ZipError::WrongPassword
        }
        _ => ZipError::Unreadable,
    }
}

/// Why a file cannot be added, such as two with one name.
fn refused(error: Problem) -> ZipError {
    match error {
        Problem::Io(error) => failure(error),
        error => ZipError::Failed {
            message: error.to_string(),
        },
    }
}

/// What to put in a ZIP file: where it is, and its name there.
struct Item {
    path: PathBuf,
    name: String,
    is_directory: bool,
    size: u64,
}

/// Adds what is at `path`, and in it, under `name`. An empty name adds only what is in it.
fn collect(path: &Path, name: &str, skip: &[&Path], items: &mut Vec<Item>) -> Result<(), ZipError> {
    // The ZIP file may be written into a directory it packs.
    if skip.contains(&path) {
        return Ok(());
    }
    let metadata = fs::metadata(path).map_err(failure)?;
    if !name.is_empty() {
        items.push(Item {
            path: path.to_owned(),
            name: name.to_owned(),
            is_directory: metadata.is_dir(),
            size: if metadata.is_dir() { 0 } else { metadata.len() },
        });
    }
    if !metadata.is_dir() {
        return Ok(());
    }
    let mut children = Vec::new();
    for entry in fs::read_dir(path).map_err(failure)? {
        let entry = entry.map_err(failure)?;
        // A link can lead back to a directory above it, without an end.
        if entry.file_type().map_err(failure)?.is_symlink() {
            continue;
        }
        children.push((
            entry.file_name().to_string_lossy().into_owned(),
            entry.path(),
        ));
    }
    children.sort();
    for (child, path) in children {
        let name = if name.is_empty() {
            child
        } else {
            format!("{name}/{child}")
        };
        collect(&path, &name, skip, items)?;
    }
    Ok(())
}

/// When the file was changed, as a ZIP file writes it.
fn modified(path: &Path) -> DateTime {
    let seconds = fs::metadata(path)
        .and_then(|metadata| metadata.modified())
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |since| since.as_secs());
    let (year, month, day) = date(seconds / 86_400);
    let time = seconds % 86_400;
    DateTime::from_date_and_time(
        year,
        month,
        day,
        (time / 3600) as u8,
        (time / 60 % 60) as u8,
        (time % 60) as u8,
    )
    .unwrap_or_default()
}

/// The date `days` after 1 January 1970.
fn date(days: u64) -> (u16, u8, u8) {
    // Counts from 1 March of year 0, so that a leap day is the last of its year.
    let days = days + 719_468;
    let era = days / 146_097;
    let of_era = days % 146_097;
    let year = (of_era - of_era / 1460 + of_era / 36_524 - of_era / 146_096) / 365;
    let of_year = of_era - (365 * year + year / 4 - year / 100);
    let month = (5 * of_year + 2) / 153;
    let day = of_year - (153 * month + 2) / 5 + 1;
    let month = if month < 10 { month + 3 } else { month - 9 };
    let year = year + era * 400 + u64::from(month <= 2);
    (year as u16, month as u8, day as u8)
}

/// Copies all of `from`, and tells `done` after each part.
fn copy(
    from: &mut impl Read,
    to: &mut impl Write,
    mut done: impl FnMut(u64) -> Result<(), ZipError>,
) -> Result<(), ZipError> {
    let mut part = vec![0; CHUNK];
    loop {
        let count = match from.read(&mut part) {
            Ok(0) => return Ok(()),
            Ok(count) => count,
            Err(error) if error.kind() == ErrorKind::Interrupted => continue,
            Err(error) => return Err(failure(error)),
        };
        done(count as u64)?;
        to.write_all(&part[..count]).map_err(failure)?;
    }
}

fn open(uri: &str) -> Result<ZipArchive<BufReader<File>>, ZipError> {
    let file = File::open(path(uri)?).map_err(failure)?;
    ZipArchive::new(BufReader::new(file)).map_err(problem)
}

/// The entry at `index`, unlocked when it needs to be.
fn entry<'a, R: Read + Seek>(
    archive: &'a mut ZipArchive<R>,
    index: usize,
    password: Option<&str>,
) -> Result<ZipFile<'a, R>, ZipError> {
    let encrypted = archive.by_index_raw(index).map_err(problem)?.encrypted();
    match password {
        Some(password) if encrypted => archive
            .by_index_decrypt(index, password.as_bytes())
            .map_err(problem),
        _ => archive.by_index(index).map_err(problem),
    }
}

impl Implementation {
    fn start<'a>(&'a self, uri: &'a str, total: u64) -> Progress<'a> {
        Progress {
            listener: &self.listener,
            uri,
            bytes: 0,
            total,
            told: 0,
        }
    }

    fn write(
        &self,
        items: &[Item],
        file: &Path,
        uri: &str,
        options: Option<&PackOptions>,
    ) -> Result<(), ZipError> {
        let level = options
            .and_then(|options| options.level)
            .unwrap_or(6)
            .min(9);
        let password = options.and_then(|options| options.password.as_deref());
        let total = items.iter().map(|item| item.size).sum();
        let mut progress = self.start(uri, total);
        let output = BufWriter::new(File::create(file).map_err(failure)?);
        let mut zip = ZipWriter::new(output);
        for item in items {
            let mut settings = SimpleFileOptions::default()
                .last_modified_time(modified(&item.path))
                .large_file(item.size >= u64::from(u32::MAX));
            settings = if level == 0 {
                settings.compression_method(CompressionMethod::Stored)
            } else {
                settings
                    .compression_method(CompressionMethod::Deflated)
                    .compression_level(Some(i64::from(level)))
            };
            if item.is_directory {
                zip.add_directory(&item.name, settings).map_err(refused)?;
                continue;
            }
            if let Some(password) = password {
                settings = settings.with_aes_encryption(AesMode::Aes256, password);
            }
            zip.start_file(&item.name, settings).map_err(refused)?;
            let mut source = File::open(&item.path).map_err(failure)?;
            copy(&mut source, &mut zip, |count| {
                progress.add(count);
                Ok(())
            })?;
        }
        zip.finish().map_err(problem)?.flush().map_err(failure)
    }
}

impl Zip for Implementation {
    async fn pack(
        &self,
        from: Vec<String>,
        to: String,
        options: Option<PackOptions>,
    ) -> Result<(), ZipError> {
        let target = path(&to)?;
        let _turn = self.packing.lock().unwrap_or_else(PoisonError::into_inner);
        // A pack that fails leaves the file that was there.
        let mut part = target.clone().into_os_string();
        part.push(".part");
        let part = PathBuf::from(part);
        let mut items = Vec::new();
        for uri in &from {
            let source = path(uri)?;
            let name = match source.file_name() {
                Some(name) if !uri.ends_with('/') => name.to_string_lossy().into_owned(),
                _ => String::new(),
            };
            collect(&source, &name, &[&target, &part], &mut items)?;
        }
        let written = self
            .write(&items, &part, &to, options.as_ref())
            .and_then(|()| fs::rename(&part, &target).map_err(failure));
        if written.is_err() {
            let _ = fs::remove_file(&part);
        }
        written
    }

    async fn unpack(
        &self,
        from: String,
        to: String,
        options: Option<UnpackOptions>,
    ) -> Result<(), ZipError> {
        let folder = path(&to)?;
        let mut archive = open(&from)?;
        let password = options
            .as_ref()
            .and_then(|options| options.password.as_deref());
        let limit = options.as_ref().and_then(|options| options.max_bytes);
        let mut total = 0;
        for index in 0..archive.len() {
            total += archive.by_index_raw(index).map_err(problem)?.size();
        }
        if limit.is_some_and(|limit| total as f64 > limit) {
            return Err(ZipError::TooLarge);
        }
        fs::create_dir_all(&folder).map_err(failure)?;
        let mut progress = self.start(&from, total);
        let mut written = 0;
        for index in 0..archive.len() {
            let mut entry = entry(&mut archive, index, password)?;
            // A name such as `../settings` would write outside the directory.
            let name = entry.enclosed_name().ok_or(ZipError::Unreadable)?;
            // What it links to can be anywhere too.
            if entry.is_symlink() {
                continue;
            }
            let file = folder.join(name);
            if entry.is_dir() {
                fs::create_dir_all(&file).map_err(failure)?;
                continue;
            }
            if let Some(parent) = file.parent() {
                fs::create_dir_all(parent).map_err(failure)?;
            }
            let mut output = File::create(&file).map_err(failure)?;
            copy(&mut entry, &mut output, |count| {
                written += count;
                // The sizes a ZIP file names can be wrong.
                if limit.is_some_and(|limit| written as f64 > limit) {
                    return Err(ZipError::TooLarge);
                }
                progress.add(count);
                Ok(())
            })?;
        }
        Ok(())
    }

    async fn list(&self, from: String) -> Result<Vec<ZipEntry>, ZipError> {
        let mut archive = open(&from)?;
        (0..archive.len())
            .map(|index| {
                let entry = archive.by_index_raw(index).map_err(problem)?;
                Ok(ZipEntry {
                    name: entry
                        .name()
                        .map_err(problem)?
                        .trim_end_matches('/')
                        .to_owned(),
                    is_directory: entry.is_dir(),
                    size: entry.size() as f64,
                    compressed_size: entry.compressed_size() as f64,
                    encrypted: entry.encrypted(),
                })
            })
            .collect()
    }

    async fn read(
        &self,
        from: String,
        name: String,
        password: Option<String>,
    ) -> Result<Vec<u8>, ZipError> {
        let mut archive = open(&from)?;
        let index = archive.index_for_name(&name).ok_or(ZipError::NotFound)?;
        let entry = entry(&mut archive, index, password.as_deref())?;
        // An app decides by the size in `list`, so a file that holds more is not read on.
        let size = entry.size();
        let mut bytes = Vec::new();
        entry
            .take(size.saturating_add(1))
            .read_to_end(&mut bytes)
            .map_err(failure)?;
        if bytes.len() as u64 > size {
            return Err(ZipError::Unreadable);
        }
        Ok(bytes)
    }

    fn progressed(&self, emitter: Emitter<ZipProgress>) -> Subscription {
        listen(&self.listener, Some(emitter));
        let listener = Arc::clone(&self.listener);
        Subscription::new(move || listen(&listener, None))
    }
}
