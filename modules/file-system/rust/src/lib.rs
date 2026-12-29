//! Rust implementation of the FileSystem module, on `std::fs`.

use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use crosstive::{Context, Create, files};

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

/// `file://` URI of a directory, which is created when it is missing.
fn directory_uri(path: &Path) -> String {
    // A directory that cannot be created shows up in the call that uses it.
    let _ = fs::create_dir_all(path);
    let mut uri = files::uri(path);
    if !uri.ends_with('/') {
        uri.push('/');
    }
    uri
}

fn path(uri: &str) -> Result<PathBuf, FileSystemError> {
    files::path(uri).ok_or_else(|| FileSystemError::InvalidInput {
        message: format!("`{uri}` is not a `file://` URI."),
    })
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
            // `NotADirectory`: the location is below a file.
            Err(error)
                if matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory) =>
            {
                return Ok(None);
            }
            Err(error) => return Err(failure(error)),
        };
        let modified_at = metadata
            .modified()
            .ok()
            .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
            // A browser keeps no time for a directory.
            .filter(|since| !since.is_zero())
            .map(|since| since.as_secs_f64() * 1000.0);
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
