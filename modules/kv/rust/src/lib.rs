//! Rust implementation of the Kv module.
//!
//! Every value lives in memory and in one append-only file,
//! `<data dir>/kv/data.log`. The format is in [`store`].

use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};

use crosstive::{Context, Create};

pub use crosstive_kv_spec as spec;
use spec::{CompactReport, Kv, KvError};

mod store;

use store::Store;

crosstive::glue!();

pub struct Implementation {
    path: PathBuf,
    /// Opened on first use, so a file that cannot be read fails the call with
    /// a `KvError` instead of failing the whole module.
    store: Mutex<Option<Store>>,
}

impl Create for Implementation {
    fn create(context: &Context) -> Result<Self, String> {
        Ok(Self {
            path: context.data_dir().join("kv").join("data.log"),
            store: Mutex::new(None),
        })
    }
}

impl Implementation {
    fn with_store<T>(
        &self,
        run: impl FnOnce(&mut Store) -> Result<T, KvError>,
    ) -> Result<T, KvError> {
        let mut slot = self.store.lock().unwrap_or_else(PoisonError::into_inner);
        if slot.is_none() {
            *slot = Some(Store::open(&self.path)?);
        }
        run(slot.as_mut().expect("the store was opened above"))
    }
}

impl Kv for Implementation {
    fn get(&self, key: String) -> Result<Option<String>, KvError> {
        self.with_store(|store| Ok(store.get(&key)))
    }

    fn set(&self, key: String, value: String) -> Result<(), KvError> {
        self.with_store(|store| store.set(key, value))
    }

    fn remove(&self, key: String) -> Result<bool, KvError> {
        self.with_store(|store| store.remove(&key))
    }

    fn keys(&self) -> Result<Vec<String>, KvError> {
        self.with_store(|store| Ok(store.keys()))
    }

    fn clear(&self) -> Result<(), KvError> {
        // Starts a new file without reading the old one, so it also recovers
        // a store that is `Unreadable`.
        let mut slot = self.store.lock().unwrap_or_else(PoisonError::into_inner);
        *slot = None;
        *slot = Some(Store::create(&self.path)?);
        Ok(())
    }

    async fn compact(&self) -> Result<CompactReport, KvError> {
        self.with_store(Store::compact)
    }
}
