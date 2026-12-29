//! Spec of the Kv module.

/// Persistent key-value storage backed by a Rust engine.
#[crosstive::module(name = "Kv", kind = "rust")]
pub trait Kv {
    /// Returns the value stored under `key`, or nothing when the key is missing.
    fn get(&self, key: String) -> Result<Option<String>, KvError>;

    /// Stores `value` under `key`, replacing any previous value.
    fn set(&self, key: String, value: String) -> Result<(), KvError>;

    /// Removes `key`. Returns `true` when a value was removed.
    fn remove(&self, key: String) -> Result<bool, KvError>;

    /// Returns every stored key, in no particular order.
    fn keys(&self) -> Result<Vec<String>, KvError>;

    /// Removes every key.
    fn clear(&self) -> Result<(), KvError>;

    /// Rewrites the storage file without stale entries and reports what was
    /// reclaimed.
    async fn compact(&self) -> Result<CompactReport, KvError>;
}

/// Result of compacting the storage file.
#[crosstive::record]
pub struct CompactReport {
    /// Bytes the storage file shrank by.
    pub freed_bytes: u64,
    /// Number of keys that remain.
    pub live_keys: u32,
}

/// Why a Kv operation failed.
#[crosstive::error]
pub enum KvError {
    /// Reading or writing the storage file failed.
    Failed {
        /// What the operating system reported.
        message: String,
    },
    /// The storage file exists but cannot be read as Kv data.
    Unreadable,
}
