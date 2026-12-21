//! Rust implementation of the FileSystem module, on `std::fs`.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use crosstive::{Context, Create};

pub use crosstive_file_system_spec as spec;
use spec::{FileInfo, FileSystem, FileSystemError};

crosstive::glue!();

pub struct Implementation {
    documents: PathBuf,
    cache: PathBuf,
}

impl Create for Implementation {
    fn create(context: &Context) -> Result<Self, String> {
        Ok(Self {
            documents: context.data_dir().join("files"),
            cache: context.cache_dir().join("files"),
        })
    }
}

/// Bytes a `file://` URI may hold as they are.
fn is_plain(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || b"-._~/!$&'()*+,;=:@".contains(&byte)
}

/// `file://` URI of a directory, which is created when it is missing.
fn directory_uri(path: &Path) -> String {
    // A directory that cannot be created shows up in the call that uses it.
    let _ = fs::create_dir_all(path);
    let mut uri = String::from("file://");
    for byte in path.to_string_lossy().bytes() {
        if is_plain(byte) {
            uri.push(char::from(byte));
        } else {
            uri.push_str(&format!("%{byte:02X}"));
        }
    }
    if !uri.ends_with('/') {
        uri.push('/');
    }
    uri
}

/// The path a `file://` URI or a plain path names.
fn path(uri: &str) -> Result<PathBuf, FileSystemError> {
    let Some(encoded) = uri.strip_prefix("file://") else {
        return if uri.starts_with('/') {
            Ok(PathBuf::from(uri))
        } else {
            Err(FileSystemError::InvalidUri)
        };
    };
    let mut bytes = Vec::with_capacity(encoded.len());
    let mut rest = encoded.bytes();
    while let Some(byte) = rest.next() {
        if byte != b'%' {
            bytes.push(byte);
            continue;
        }
        let digits = [rest.next(), rest.next()];
        let [Some(high), Some(low)] = digits.map(|d| d.and_then(|d| char::from(d).to_digit(16)))
        else {
            return Err(FileSystemError::InvalidUri);
        };
        bytes.push((high * 16 + low) as u8);
    }
    let decoded = String::from_utf8(bytes).map_err(|_| FileSystemError::InvalidUri)?;
    if !decoded.starts_with('/') {
        return Err(FileSystemError::InvalidUri);
    }
    Ok(PathBuf::from(decoded))
}

/// Whether both paths name one existing file, also through a symbolic or a hard link.
fn is_same_file(from: &Path, to: &Path) -> bool {
    let (Ok(source), Ok(target)) = (fs::metadata(from), fs::metadata(to)) else {
        return false;
    };
    if !source.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        (source.dev(), source.ino()) == (target.dev(), target.ino())
    }
    // WASI has no file identity, and its `canonicalize` may be unsupported.
    #[cfg(not(unix))]
    {
        let _ = target;
        from == to
            || matches!((fs::canonicalize(from), fs::canonicalize(to)), (Ok(a), Ok(b)) if a == b)
    }
}

fn failure(error: std::io::Error) -> FileSystemError {
    match error.kind() {
        ErrorKind::NotFound => FileSystemError::NotFound,
        ErrorKind::PermissionDenied => FileSystemError::PermissionDenied,
        ErrorKind::InvalidData => FileSystemError::NotText,
        _ => FileSystemError::Failed {
            message: error.to_string(),
        },
    }
}

impl FileSystem for Implementation {
    fn document_directory(&self) -> String {
        directory_uri(&self.documents)
    }

    fn cache_directory(&self) -> String {
        directory_uri(&self.cache)
    }

    async fn info(&self, uri: String) -> Result<Option<FileInfo>, FileSystemError> {
        let metadata = match fs::metadata(path(&uri)?) {
            Ok(metadata) => metadata,
            Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(failure(error)),
        };
        let modified_at = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            .map_or(0.0, |since| since.as_secs_f64() * 1000.0);
        Ok(Some(FileInfo {
            is_directory: metadata.is_dir(),
            size: if metadata.is_dir() {
                0.0
            } else {
                metadata.len() as f64
            },
            modified_at,
        }))
    }

    async fn list(&self, uri: String) -> Result<Vec<String>, FileSystemError> {
        let mut names = Vec::new();
        for entry in fs::read_dir(path(&uri)?).map_err(failure)? {
            names.push(
                entry
                    .map_err(failure)?
                    .file_name()
                    .to_string_lossy()
                    .into_owned(),
            );
        }
        names.sort();
        Ok(names)
    }

    async fn read_text(&self, uri: String) -> Result<String, FileSystemError> {
        fs::read_to_string(path(&uri)?).map_err(failure)
    }

    async fn read_bytes(&self, uri: String) -> Result<Vec<u8>, FileSystemError> {
        fs::read(path(&uri)?).map_err(failure)
    }

    async fn write_text(&self, uri: String, text: String) -> Result<(), FileSystemError> {
        fs::write(path(&uri)?, text).map_err(failure)
    }

    async fn write_bytes(&self, uri: String, bytes: Vec<u8>) -> Result<(), FileSystemError> {
        fs::write(path(&uri)?, bytes).map_err(failure)
    }

    async fn make_directory(&self, uri: String) -> Result<(), FileSystemError> {
        fs::create_dir_all(path(&uri)?).map_err(failure)
    }

    async fn copy(&self, from: String, to: String) -> Result<(), FileSystemError> {
        let (from, to) = (path(&from)?, path(&to)?);
        // `fs::copy` empties `to` before it reads `from`, so a file copied onto itself would be lost.
        if is_same_file(&from, &to) {
            return Ok(());
        }
        fs::copy(from, to).map(drop).map_err(failure)
    }

    async fn rename(&self, from: String, to: String) -> Result<(), FileSystemError> {
        fs::rename(path(&from)?, path(&to)?).map_err(failure)
    }

    async fn remove(&self, uri: String) -> Result<(), FileSystemError> {
        let path = path(&uri)?;
        let removed = match fs::symlink_metadata(&path) {
            Ok(metadata) if metadata.is_dir() => fs::remove_dir_all(&path),
            Ok(_) => fs::remove_file(&path),
            Err(error) => Err(error),
        };
        match removed {
            Err(error) if error.kind() != ErrorKind::NotFound => Err(failure(error)),
            _ => Ok(()),
        }
    }
}
