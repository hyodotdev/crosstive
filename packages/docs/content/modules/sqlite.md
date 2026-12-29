---
title: Sqlite
description: SQLite databases with migrations and transactions on iOS, Android, Apple TV, and the web.
generated: api sqlite
---

```bash
npx crosstive add sqlite
```

```ts
import { Sqlite } from "@crosstive/sqlite";

await Sqlite.migrate("notes", [
  "CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL)",
]);
await Sqlite.run("notes", "INSERT INTO notes (text) VALUES (?)", ["Buy milk"]);
await Sqlite.query("notes", "SELECT id, text FROM notes");
// [{ id: 1, text: "Buy milk" }]
```

The first argument names the database. A name holds letters, digits, `-`, `_`,
and `.`, and the database is created when a call first uses it.

## Setup

Nothing. On Android the module brings a SQLite of its own into the app, so
every phone runs the same version. iOS and Apple TV use the system's. On the
web the module serves its own `.wasm` file and needs no bundler setting and no
special headers.

## A list that stays

Keep the SQL in one file, and call `migrate` before anything else uses the
database:

```ts
// notes.ts
import { Sqlite } from "@crosstive/sqlite";

const DATABASE = "notes";

const steps = [
  "CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL)",
  // Added in version 1.1 of the app.
  `ALTER TABLE notes ADD COLUMN done INTEGER NOT NULL DEFAULT 0;
   CREATE INDEX notes_done ON notes (done);`,
];

export interface Note {
  id: number;
  text: string;
  done: number; // 1 or 0
}

// Does nothing once every step ran, so each call below may start with it.
const ready = () => Sqlite.migrate(DATABASE, steps);

export async function allNotes(): Promise<Note[]> {
  await ready();
  return Sqlite.query<Note>(
    DATABASE,
    "SELECT id, text, done FROM notes ORDER BY id DESC",
  );
}

export async function addNote(text: string): Promise<number> {
  await ready();
  const { lastInsertId } = await Sqlite.run(
    DATABASE,
    "INSERT INTO notes (text) VALUES (?)",
    [text],
  );
  return lastInsertId;
}

export async function setDone(id: number, done: boolean): Promise<void> {
  await ready();
  await Sqlite.run(DATABASE, "UPDATE notes SET done = ? WHERE id = ?", [
    done,
    id,
  ]);
}
```

```tsx
import { SqliteError } from "@crosstive/sqlite";
import { useEffect, useState } from "react";
import { Button, Text, TextInput, View } from "react-native";
import { addNote, allNotes, type Note, setDone } from "./notes";

export function Notes() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);

  const change = async (work?: Promise<unknown>) => {
    try {
      await work;
      setNotes(await allNotes());
      setProblem(null);
    } catch (error) {
      if (!(error instanceof SqliteError)) throw error;
      setProblem(`${error.code}: ${error.message}`);
    }
  };

  useEffect(() => {
    change();
  }, []);

  return (
    <View>
      <TextInput value={text} onChangeText={setText} placeholder="A note" />
      <Button
        title="Add"
        onPress={() => {
          setText("");
          change(addNote(text));
        }}
      />
      {notes.map((note) => (
        <Text
          key={note.id}
          onPress={() => change(setDone(note.id, note.done === 0))}
        >
          {note.done ? "✓ " : ""}
          {note.text}
        </Text>
      ))}
      {problem && <Text>{problem}</Text>}
    </View>
  );
}
```

## Migrations

`migrate` takes every step the app has ever had and runs those the database
has not seen, all in one transaction. When one fails, none of them has changed
anything, and the message starts with the number of the step. It returns how
many ran.

- **Add steps at the end.** Never change, remove, or reorder one that shipped.
- **A step may hold several statements**, separated by `;`. It takes no
  parameters.
- **A database that has run more steps than you pass** fails with
  `newer-database`. That happens when a person installs an older version of
  the app.
- **To rebuild a table others refer to**, run `PRAGMA foreign_keys = OFF` with
  `run` before `migrate`, and turn it on again after, also when `migrate`
  failed. SQLite ignores that setting inside a transaction.

The count is in `PRAGMA user_version`, so do not set that yourself.

## Transactions

`transaction` runs its statements together, or none of them:

```ts
import { Sqlite, SqliteError } from "@crosstive/sqlite";

try {
  const [taken, given] = await Sqlite.transaction("bank", [
    {
      sql: "UPDATE accounts SET cents = cents - ? WHERE id = ?",
      parameters: [500, 1],
    },
    {
      sql: "UPDATE accounts SET cents = cents + ? WHERE id = ?",
      parameters: [500, 2],
    },
  ]);
  taken.changes; // 1
} catch (error) {
  if (error instanceof SqliteError && error.code === "constraint") {
    // A CHECK (cents >= 0) refused it, and neither account has changed.
  } else {
    throw error;
  }
}
```

It is also the fast way to write many rows: each `run` on its own waits for
the storage. `transaction` and `migrate` refuse `BEGIN`, `COMMIT`, `END`, and
`ROLLBACK`; `SAVEPOINT` works.

### Do not send `BEGIN` with `run`

It works, but the whole app shares the database's one connection. Until your
`COMMIT`, each `run` and `query` from anywhere in the app is part of your
transaction:

- Your `ROLLBACK` also undoes what another screen has just saved.
- `transaction` and a second `BEGIN` fail, and so does `migrate` when it has a
  step to run.
- When your code throws before the `COMMIT`, the transaction stays open, and
  everything written since is gone when the app ends.

When a write depends on what is stored, let one statement do both:

```ts
import { Sqlite } from "@crosstive/sqlite";

/** Takes a seat, unless none is left. */
export async function takeSeat(eventId: number): Promise<boolean> {
  const { changes } = await Sqlite.run(
    "events",
    "UPDATE events SET seats = seats - 1 WHERE id = ? AND seats > 0",
    [eventId],
  );
  return changes === 1;
}
```

`INSERT … SELECT` and `INSERT … ON CONFLICT DO UPDATE` do the same for new
rows, and all of them can be part of a `transaction`.

## Export and import a file

`exportFile` writes a database to one SQLite file, and `importFile` makes a
database from one. On iOS and Android, a backup the user keeps and its way
back:

```bash
npx crosstive add sqlite file-system sharing document-picker
```

```ts
import { DocumentPicker } from "@crosstive/document-picker";
import { FileSystem } from "@crosstive/file-system";
import { Sharing } from "@crosstive/sharing";
import { Sqlite, SqliteError } from "@crosstive/sqlite";

export async function saveBackup(): Promise<void> {
  const file = FileSystem.cacheDirectory() + "notes.db";
  await Sqlite.exportFile("notes", file);
  await Sharing.share({ files: [file], mimeType: "application/vnd.sqlite3" });
}

/** Returns `false` when the user chose no file, or one that is no database. */
export async function restoreBackup(): Promise<boolean> {
  const [file] = await DocumentPicker.pick({});
  if (file === undefined) return false;
  try {
    await Sqlite.importFile("notes", file.uri, { replace: true });
    return true;
  } catch (error) {
    if (error instanceof SqliteError && error.code === "unreadable") {
      return false;
    }
    throw error;
  }
}
```

- **`replace: true` replaces the database** in one step, once the file turned
  out to be a database. A failure leaves the old one as it was. Without it,
  `importFile` fails with `exists` while there is a database of that name.
- **The file you import** stays as it is.
- **The file is checked** by opening a copy and reading its tables. Whether
  they are the ones your app expects is for you to check.
- **The count of `migrate` comes along**, so the next `migrate` runs only the
  steps the file has not seen.
- **`exportFile` replaces the file** that is there once the new one is
  complete. It takes everything that is written, and needs no `close`.

## Values

| You pass             | SQLite stores | A row returns                          |
| -------------------- | ------------- | -------------------------------------- |
| `null`               | `NULL`        | `null`                                 |
| `true`, `false`      | `1`, `0`      | `1`, `0`                               |
| A whole number       | `INTEGER`     | A number, or text when it is too large |
| Any other number     | `REAL`        | A number                               |
| Text                 | `TEXT`        | Text                                   |
| `{ base64: "AP8Q" }` | `BLOB`        | `{ base64: "AP8Q" }`                   |

- **Always pass values as parameters.** Text that is put into the SQL can
  change what the SQL does.
- **An integer above 9007199254740991**, or below its negative, comes back as
  text, since a JavaScript number does not hold it exactly. To write one, pass
  it as text and use `CAST(? AS INTEGER)`.
- **Two columns with one name**, as in a join: rename one with `AS`, or only the
  later one is in the row.
- **Dates** have no type of their own. Store `Date.now()`, or
  `date.toISOString()`.
- **Keep pictures and other large files** in the
  [file system](/modules/file-system), and their location in the database. A
  blob crosses to JavaScript as base64.

## Errors

| `code`           | When                                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invalid-input`  | The database name is empty, starts with `.`, or holds another character than those above; the SQL is not one statement; the parameters do not fit its `?`; or the directory to export to is missing. `message` says which |
| `constraint`     | A row broke `UNIQUE`, `NOT NULL`, `CHECK`, a foreign key, or a primary key                                                                                                                                                |
| `newer-database` | The database has run more steps than `migrate` was given                                                                                                                                                                  |
| `exists`         | A database of the name you import to is there                                                                                                                                                                             |
| `unreadable`     | The file to import is missing, cut short, or no SQLite database; `message` says which                                                                                                                                     |
| `failed`         | Anything else SQLite reports, such as a mistake in the SQL or full storage; `message` says what                                                                                                                           |
| `unavailable`    | This browser keeps no files for the site, as in some private windows, or the page is neither `https` nor `localhost`                                                                                                      |

## Behavior

- **Calls to one database run one at a time, in the order you make them.** On
  iOS 17 and older, await each call before the next one that depends on it.
  Calls to different databases do not wait for each other on iOS and Android.
- **Foreign keys are checked**, which SQLite leaves off by default.
- **A database stays open** until `close`. You rarely need that: the system
  closes it with the app, and nothing written is lost.
- **`remove` deletes the data for good.** It closes the database first.
- **A reload of the JavaScript** closes every database and rolls back a
  transaction that `BEGIN` left open.

## Where the data is

- **iOS** keeps the databases in Application Support, which iCloud and
  computer backups include. An app that iOS starts in the background
  [before the first unlock](/modules/background-tasks#before-the-first-unlock)
  gets `failed`.
- **Android** keeps them in the app's files. A Crosstive app has Android's
  backup off (`android:allowBackup` in the manifest). An app that turns it on
  backs up to 25 MB, these files included, unless its backup rules leave out
  `crosstive/sqlite`.
- **Apple TV** gives an app no persistent storage. The databases are in the
  caches, which tvOS may clear while the app is not running.
- **The web** keeps them in the site's private files. A browser may clear them
  when space is low or the person clears the site's data.

They are not encrypted beyond what the device does. Keep a password or a token
in [SecureStore](/modules/secure-store).

## Platform notes

- **On the web, one tab at a time has the databases.** It hands them to another
  tab that needs them, once its own calls and transactions are done. While
  `PRAGMA foreign_keys` is off it keeps them. A call that waits longer than 5
  seconds fails with `failed`. Temporary tables, `last_insert_rowid()`, and other `PRAGMA`
  settings do not survive the change of tabs.
- **On the web, `importFile` and `exportFile`** use the files of
  [FileSystem](/modules/file-system), so the app needs that module.
  `importFile` also takes a `blob:` URL, as `DocumentPicker` returns, but
  refuses a file with a `-wal` or `-journal` next to it. The whole file is in
  memory meanwhile.
- **On the web, a `Content-Security-Policy`** has to allow `worker-src blob:`
  and `script-src 'wasm-unsafe-eval'`.
- **The version of SQLite** is the module's own on Android and the web, and
  the system's on iOS and Apple TV. Check that a recent feature is there on
  the oldest iOS you support: `SELECT sqlite_version()`.

## Coming from `expo-sqlite`

| expo-sqlite                         | Sqlite                                                          |
| ----------------------------------- | --------------------------------------------------------------- |
| `openDatabaseAsync("notes.db")`     | Nothing to open: pass the name, such as `"notes"`, to each call |
| `runAsync`, `getAllAsync`           | `run`, `query`                                                  |
| `getFirstAsync`                     | `(await Sqlite.query(name, sql))[0]`                            |
| `execAsync` that creates the tables | [`migrate`](#migrations)                                        |
| `withTransactionAsync(callback)`    | [`transaction`](#transactions) with a list of statements        |
| `$name` parameters                  | `?`, in order                                                   |
| Blobs as `Uint8Array`               | `{ base64: "…" }`                                               |

An update of the app finds the old database when you import it once, before
anything else uses the new one. For `openDatabaseAsync("notes.db")`:

```ts
import { FileSystem } from "@crosstive/file-system";
import { Sqlite } from "@crosstive/sqlite";
import { Platform } from "react-native";

// Where expo-sqlite keeps its databases, seen from `documentDirectory()`.
const OLD = Platform.select({
  ios: "../../../../Documents/SQLite/",
  android: "../../SQLite/",
});

const steps = [
  "CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL)",
];

/** Call it when the app starts, and wait for it. */
export async function openNotes(): Promise<void> {
  if (OLD !== undefined && !(await Sqlite.databases()).includes("notes")) {
    const old = `${FileSystem.documentDirectory()}${OLD}notes.db`;
    if ((await FileSystem.info(old)) !== null) {
      await Sqlite.importFile("notes", old);
    }
  }
  await Sqlite.migrate("notes", steps);
}
```

- **What the old app wrote last** may still be in `notes.db-wal`. Leave that
  file next to `notes.db`: the import takes it in.
- **`migrate` counts in `PRAGMA user_version`**, as many apps on expo-sqlite
  do. If yours left it at 0, every step runs, so the first ones need
  `IF NOT EXISTS`. If it set 3, `migrate` skips the first three steps: put the
  three that made those tables there.
- **An app that chose its own directory** in `openDatabaseAsync` has the file
  there.
- **On the web** the old databases cannot be read.
