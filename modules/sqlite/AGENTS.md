# Sqlite Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Sqlite.

- **The three implementations answer alike**, down to the messages this module
  writes itself. Change a rule in `Connection.swift`, `Connection.kt`, and
  `worker.ts` together: how values bind and come back, what counts as one
  statement, when `changes` is `0`, and that a transaction refuses `COMMIT`.
- **One queue for each database** on iOS and Android, one worker for all of
  them on the web. A connection opens with the first call and is used on its
  queue only.
- **`changes` compares `total_changes`** before and after: SQLite keeps the
  count of the last `INSERT`, `UPDATE`, or `DELETE` when another statement runs.
- **iOS and the web refuse `COMMIT` in a transaction** with an authorizer.
  Android's driver offers none, and neither the end of a statement nor its
  number of parameters, so `Script.kt` reads the SQL for all three. It has to
  split like `sqlite3_complete`.
- **Files** are `<name>.sqlite` in `crosstive/sqlite` of Application Support
  (iOS), the caches (tvOS), and `filesDir` (Android). The suffix keeps a
  database named `a-wal` apart from the log of `a`.
- **`importFile` opens a copy first**, with the `-wal` or `-journal` next to the
  source, so SQLite takes in what they hold and refuses what is no database.
  Then a rename puts the copy, which is one file by then, in the place of the
  database. The web has no rename: `replace` copies with SQLite's backup, which is
  one transaction.
- **`exportFile` is `VACUUM INTO`** a file next to the target, then a rename.
  It keeps row IDs and `user_version`, and fails inside a transaction.
- **Text in double quotes** is a string when no column has the name, on every
  platform. SQLite's web build turns that off, so `worker.ts` turns it on.
- **A reload** closes each connection on its queue, which rolls back what the
  JavaScript that is gone left open.
- **Android** bundles `androidx.sqlite:sqlite-bundled`, so the version of
  SQLite does not depend on the phone.

## The web

- **`web/engine.ts` and `web/sqlite3.wasm` are built** by
  `web/worker/build.sh` from `worker.ts` and the pinned
  `@sqlite.org/sqlite-wasm`. Run it after a change of `worker.ts` or the
  version. Metro cannot read the package, which uses `import.meta`, and cannot
  bundle a worker, so the worker is text that starts from a `blob:` URL.
- **The `opfs-sahpool` file system** needs no cross-origin isolation headers,
  which GitHub Pages cannot send. It holds its files open, so one tab at a time
  has them, under a Web Lock. A tab that wants them says so on a
  `BroadcastChannel`; the holder closes its databases and lets go once no call
  and no transaction needs them, and foreign keys are on: a new connection
  would turn them on in the middle of a migration.
- **`preserveOnInitFailure` must stay.** Without it, a start that finds a file
  held by another tab deletes every database.
- **`web/files.ts` reads and writes the files** of an import or export through
  the FileSystem module; the worker gets and gives bytes. Calls made after an
  import wait on the page until it is done.
- **Verify:** the conformance suite on every platform. On iOS and Android also
  import a file whose `-wal` holds changes. In a browser also reload in the
  middle of a transaction, and write from two tabs at once.
