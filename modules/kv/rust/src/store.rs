//! The storage file and its in-memory index.
//!
//! The file is a header followed by records, each appended with one write:
//!
//! ```text
//! header   "CTSKV01\n"
//! record   crc32: u32 | key length: u32 | value length: u32 | key | value
//! ```
//!
//! Integers are little-endian. The checksum covers the rest of the record. A
//! value length of `u32::MAX` marks a removal and no value follows. A later
//! record for a key replaces an earlier one, so the file grows until it is
//! compacted.
//!
//! A record that runs past the end of the file is an append the process did
//! not finish; it is cut off on open, and so are zeros up to the end of the
//! file, which a power loss can leave. Any other record with a wrong checksum
//! makes the store `Unreadable`.
//!
//! Writes are not synced one by one: they survive the app being killed, and a
//! power loss can drop the most recent ones. `compact` syncs.

use std::collections::HashMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};

use crate::spec::{CompactReport, KvError};

const HEADER: &[u8] = b"CTSKV01\n";
/// Bytes of a record before its key.
const RECORD_HEADER: usize = 12;
/// Value length that marks a removal.
const REMOVED: u32 = u32::MAX;
/// On open, a file with more stale bytes than this and than live bytes is
/// compacted.
const COMPACT_ON_OPEN_ABOVE: u64 = 64 * 1024;

pub(crate) struct Store {
    path: PathBuf,
    file: File,
    entries: HashMap<String, String>,
    /// Bytes in the file.
    size: u64,
    /// Bytes of the records that hold the current values.
    live: u64,
}

impl Store {
    /// Opens the file at `path`, creating it when it is missing.
    pub(crate) fn open(path: &Path) -> Result<Self, KvError> {
        let data = match fs::read(path) {
            Ok(data) if !data.is_empty() => data,
            Ok(_) => return Self::create(path),
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Self::create(path),
            Err(error) => return Err(io_error(error)),
        };
        if !data.starts_with(HEADER) {
            return Err(KvError::Unreadable);
        }

        let mut entries = HashMap::new();
        let mut live = 0;
        let mut offset = HEADER.len();
        while let Some(record) = Record::read(&data[offset..])? {
            let key = record.key.to_owned();
            let previous = match record.value {
                Some(value) => {
                    live += record.len as u64;
                    entries.insert(key.clone(), value.to_owned())
                }
                None => entries.remove(&key),
            };
            if let Some(previous) = previous {
                live -= record_len(&key, &previous);
            }
            offset += record.len;
        }

        let file = OpenOptions::new()
            .append(true)
            .open(path)
            .map_err(io_error)?;
        let size = offset as u64;
        if size < data.len() as u64 {
            file.set_len(size).map_err(io_error)?;
        }
        let mut store = Self {
            path: path.to_owned(),
            file,
            entries,
            size,
            live,
        };
        let stale = size - HEADER.len() as u64 - live;
        if stale > live.max(COMPACT_ON_OPEN_ABOVE) {
            // Every entry is read already: a phone without room for a second file keeps this one.
            let _ = store.compact();
        }
        Ok(store)
    }

    /// Starts an empty file at `path`, replacing any file there.
    pub(crate) fn create(path: &Path) -> Result<Self, KvError> {
        if let Some(directory) = path.parent() {
            fs::create_dir_all(directory).map_err(io_error)?;
        }
        fs::write(path, HEADER).map_err(io_error)?;
        let file = OpenOptions::new()
            .append(true)
            .open(path)
            .map_err(io_error)?;
        Ok(Self {
            path: path.to_owned(),
            file,
            entries: HashMap::new(),
            size: HEADER.len() as u64,
            live: 0,
        })
    }

    pub(crate) fn get(&self, key: &str) -> Option<String> {
        self.entries.get(key).cloned()
    }

    pub(crate) fn keys(&self) -> Vec<String> {
        self.entries.keys().cloned().collect()
    }

    pub(crate) fn set(&mut self, key: String, value: String) -> Result<(), KvError> {
        self.append(&encode(&key, Some(&value))?)?;
        self.live += record_len(&key, &value);
        if let Some(previous) = self.entries.insert(key.clone(), value) {
            self.live -= record_len(&key, &previous);
        }
        Ok(())
    }

    pub(crate) fn remove(&mut self, key: &str) -> Result<bool, KvError> {
        if !self.entries.contains_key(key) {
            return Ok(false);
        }
        self.append(&encode(key, None)?)?;
        if let Some(previous) = self.entries.remove(key) {
            self.live -= record_len(key, &previous);
        }
        Ok(true)
    }

    /// Rewrites the file with one record per key and swaps it in.
    pub(crate) fn compact(&mut self) -> Result<CompactReport, KvError> {
        let mut data = HEADER.to_vec();
        for (key, value) in &self.entries {
            data.extend_from_slice(&encode(key, Some(value))?);
        }

        // Opened for appending before the swap, so the store never holds a
        // handle to a file that is no longer at `path`.
        let temporary = self.path.with_extension("log.tmp");
        match fs::remove_file(&temporary) {
            Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(io_error(error)),
            _ => {}
        }
        self.file = self.swap_in(&data, &temporary).map_err(|error| {
            // Takes room on a disk that may have none left.
            let _ = fs::remove_file(&temporary);
            io_error(error)
        })?;

        let size = data.len() as u64;
        let freed_bytes = self.size.saturating_sub(size) as f64;
        self.size = size;
        Ok(CompactReport {
            freed_bytes,
            live_keys: self.entries.len() as u32,
        })
    }

    /// Writes `data` beside the file and puts it in the file's place.
    fn swap_in(&self, data: &[u8], temporary: &Path) -> io::Result<File> {
        let mut file = OpenOptions::new()
            .append(true)
            .create_new(true)
            .open(temporary)?;
        file.write_all(data)?;
        file.sync_all()?;
        fs::rename(temporary, &self.path)?;
        Ok(file)
    }

    fn append(&mut self, record: &[u8]) -> Result<(), KvError> {
        if let Err(error) = self.file.write_all(record) {
            // Cuts off what a failed write left, so the next record starts
            // where the index expects it.
            let _ = self.file.set_len(self.size);
            return Err(io_error(error));
        }
        self.size += record.len() as u64;
        Ok(())
    }
}

/// One record in the file.
struct Record<'a> {
    key: &'a str,
    /// `None` for a removal.
    value: Option<&'a str>,
    /// Bytes the record takes in the file.
    len: usize,
}

impl<'a> Record<'a> {
    /// Reads the record at the start of `data`, or `None` when `data` ends
    /// before the record does.
    fn read(data: &'a [u8]) -> Result<Option<Self>, KvError> {
        let Some(header) = data.get(..RECORD_HEADER) else {
            return Ok(None);
        };
        let field = |index: usize| {
            let bytes = header[index * 4..index * 4 + 4]
                .try_into()
                .expect("a field is four bytes");
            u32::from_le_bytes(bytes)
        };
        let (checksum, key_len, value_len) = (field(0), field(1) as usize, field(2));
        let stored_value_len = if value_len == REMOVED {
            0
        } else {
            value_len as usize
        };
        // Checked, because a damaged length can exceed a 32-bit address space.
        let len = RECORD_HEADER
            .checked_add(key_len)
            .and_then(|len| len.checked_add(stored_value_len));
        let Some(record) = len.and_then(|len| data.get(..len)) else {
            return Ok(None);
        };
        let len = record.len();
        if crc32(&record[4..]) != checksum {
            let is_unwritten = data.iter().all(|byte| *byte == 0);
            return if is_unwritten {
                Ok(None)
            } else {
                Err(KvError::Unreadable)
            };
        }

        let (key, value) = record[RECORD_HEADER..].split_at(key_len);
        let text = |bytes| std::str::from_utf8(bytes).map_err(|_| KvError::Unreadable);
        Ok(Some(Self {
            key: text(key)?,
            value: if value_len == REMOVED {
                None
            } else {
                Some(text(value)?)
            },
            len,
        }))
    }
}

/// Bytes a record that stores `value` under `key` takes in the file.
fn record_len(key: &str, value: &str) -> u64 {
    (RECORD_HEADER + key.len() + value.len()) as u64
}

/// Builds a record. `None` as the value builds a removal.
fn encode(key: &str, value: Option<&str>) -> Result<Vec<u8>, KvError> {
    let too_large = || KvError::Failed {
        message: "a key or value is larger than 4 GiB".into(),
    };
    let key_len = u32::try_from(key.len()).map_err(|_| too_large())?;
    let value_len = match value {
        Some(value) => u32::try_from(value.len())
            .ok()
            .filter(|len| *len != REMOVED)
            .ok_or_else(too_large)?,
        None => REMOVED,
    };

    let value = value.unwrap_or_default();
    let mut record = Vec::with_capacity(RECORD_HEADER + key.len() + value.len());
    record.extend_from_slice(&[0; 4]);
    record.extend_from_slice(&key_len.to_le_bytes());
    record.extend_from_slice(&value_len.to_le_bytes());
    record.extend_from_slice(key.as_bytes());
    record.extend_from_slice(value.as_bytes());
    let checksum = crc32(&record[4..]);
    record[..4].copy_from_slice(&checksum.to_le_bytes());
    Ok(record)
}

fn io_error(error: io::Error) -> KvError {
    KvError::Failed {
        message: error.to_string(),
    }
}

/// CRC-32 as used by zlib and PNG.
fn crc32(data: &[u8]) -> u32 {
    const TABLE: [u32; 256] = {
        let mut table = [0; 256];
        let mut index = 0;
        while index < 256 {
            let mut value = index as u32;
            let mut bit = 0;
            while bit < 8 {
                value = (value >> 1) ^ (0xEDB8_8320 & (value & 1).wrapping_neg());
                bit += 1;
            }
            table[index] = value;
            index += 1;
        }
        table
    };
    !data.iter().fold(!0, |crc: u32, byte| {
        (crc >> 8) ^ TABLE[((crc ^ u32::from(*byte)) & 0xFF) as usize]
    })
}

#[cfg(test)]
mod tests {
    use super::crc32;

    #[test]
    fn crc32_matches_the_standard_check_value() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
    }
}
