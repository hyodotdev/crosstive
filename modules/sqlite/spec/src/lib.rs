//! Spec of the Sqlite module: declarations only.
//!
//! A value is JSON: `null`, a boolean, which is stored as `1` or `0`, a
//! number, or text. Bytes are an object `{ base64: "…" }`, both as a
//! parameter and in a row. An integer in a row beyond ±9007199254740991, the
//! last a JavaScript number holds exactly, is text.

use std::collections::HashMap;

/// Keeps data in SQLite databases of the app. A database is a name, such as
/// `notes`; it is created when a call first uses it, and stays open until
/// `close`. Calls to one database run one at a time, in order. On iOS 17
/// and older, await each call before the next one that depends on it.
/// Implemented in Swift and Kotlin, and in TypeScript on the web, where the
/// browser keeps the databases for the site.
#[crosstive::module(name = "Sqlite", kind = "platform")]
pub trait Sqlite {
    /// Runs one statement that returns no rows. A parameter stands for
    /// each `?`, in order; SQL without a `?` needs none.
    async fn run(
        &self,
        database: String,
        sql: String,
        parameters: Option<Vec<crosstive::Json>>,
    ) -> Result<RunResult, SqliteError>;

    /// Runs one statement and returns its rows, each with its columns by
    /// name. Of two columns with one name, the later one stays: name them
    /// with `AS`.
    async fn query(
        &self,
        database: String,
        sql: String,
        parameters: Option<Vec<crosstive::Json>>,
    ) -> Result<Vec<HashMap<String, crosstive::Json>>, SqliteError>;

    /// Runs statements in one transaction and returns what each did. When
    /// one fails, none of them has changed anything.
    async fn transaction(
        &self,
        database: String,
        statements: Vec<Statement>,
    ) -> Result<Vec<RunResult>, SqliteError>;

    /// Brings the tables up to date. Each step is SQL, which may hold
    /// several statements, and runs once in the life of the database: the
    /// steps an earlier version of the app ran are skipped. Add steps at
    /// the end, and never change one that shipped. Returns how many ran.
    /// All of them run in one transaction. The count is kept in
    /// `PRAGMA user_version`.
    async fn migrate(&self, database: String, steps: Vec<String>) -> Result<u32, SqliteError>;

    /// Closes a database. The next call opens it again.
    async fn close(&self, database: String) -> Result<(), SqliteError>;

    /// Closes a database and deletes it with everything in it. Does
    /// nothing when there is none.
    async fn remove(&self, database: String) -> Result<(), SqliteError>;

    /// The names of the databases there are, in alphabetical order.
    async fn databases(&self) -> Result<Vec<String>, SqliteError>;

    /// Makes a database from a SQLite file, which stays as it is. `from`
    /// is a `file://` URI. With a database of this name there, it rejects
    /// with `exists`, unless `replace` is set.
    async fn import_file(
        &self,
        database: String,
        from: String,
        options: ImportOptions,
    ) -> Result<(), SqliteError>;

    /// Writes a database to one SQLite file, replacing it. `to` is a
    /// `file://` URI in a directory that exists. Fails while a transaction
    /// that `BEGIN` started is open.
    async fn export_file(&self, database: String, to: String) -> Result<(), SqliteError>;
}

/// One statement of a transaction.
#[crosstive::record]
pub struct Statement {
    /// The SQL, with a `?` for each parameter.
    pub sql: String,
    /// The value of each `?`, in order. None unless set.
    pub parameters: Option<Vec<crosstive::Json>>,
}

/// How `import_file` treats a database that is there.
#[crosstive::record]
pub struct ImportOptions {
    /// Replaces the database of this name at once, after the file turned
    /// out to be one. A failure leaves it as it is. Off unless set.
    pub replace: Option<bool>,
}

/// What a statement did.
#[crosstive::record]
pub struct RunResult {
    /// How many rows it inserted, changed, or deleted.
    pub changes: u32,
    /// The row ID of the last row inserted into the database, or `0` when
    /// none was since it opened.
    pub last_insert_id: f64,
}

/// Why a Sqlite operation failed.
#[crosstive::error]
pub enum SqliteError {
    /// The database name is empty, starts with `.`, or holds something
    /// other than letters, digits, `-`, `_`, and `.`.
    InvalidName,
    /// The number of parameters is not the number of `?`, or a parameter
    /// is a list or an object without `base64`.
    InvalidParameter {
        /// Which parameter, and why.
        message: String,
    },
    /// A row broke a constraint of its table, such as `UNIQUE`.
    Constraint {
        /// What SQLite reported.
        message: String,
    },
    /// A newer version of the app made the database: it has run more steps
    /// than `migrate` was given.
    NewerDatabase,
    /// A database with this name is there already.
    Exists,
    /// The file to import is missing, cut short, or no SQLite database,
    /// or the file to export to has no directory.
    InvalidFile {
        /// What is wrong with it.
        message: String,
    },
    /// SQLite reported another failure, such as a mistake in the SQL.
    Failed {
        /// What it reported.
        message: String,
    },
    /// This browser keeps no files for the site.
    Unavailable,
}
