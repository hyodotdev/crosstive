# @crosstive/sqlite

SQLite databases with migrations and transactions for React Native, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Apple TV, Web.

```ts
import { Sqlite } from "@crosstive/sqlite";

await Sqlite.migrate("notes", [
  "CREATE TABLE notes (id INTEGER PRIMARY KEY, text TEXT NOT NULL)",
]);
await Sqlite.run("notes", "INSERT INTO notes (text) VALUES (?)", ["Buy milk"]);
await Sqlite.query("notes", "SELECT id, text FROM notes"); // [{ id: 1, text: "Buy milk" }]
```

## Install

```bash
npx crosstive add sqlite
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/sqlite). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/sqlite/generated/reference.md),
which is generated from the module's Rust spec.

## Licenses

`web/sqlite3.wasm` and `web/engine.ts` hold SQLite's own WebAssembly build,
[`@sqlite.org/sqlite-wasm`](https://www.npmjs.com/package/@sqlite.org/sqlite-wasm),
under the Apache License 2.0 in `web/LICENSE.sqlite-wasm.md`. SQLite itself is
in the public domain.
