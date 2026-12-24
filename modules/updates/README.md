# @crosstive/updates

New JavaScript and images for an app people already have, without a store release.
You sign the update and put its files on any web host; there is no service to sign up
for. An update that fails to start is taken back. Implemented in Swift and Kotlin.

**Works on:** iOS, Android, Apple TV.

```ts
import { Updates } from "@crosstive/updates";

export async function updateNow() {
  if (await Updates.download()) await Updates.reload();
}
```

Without any code the app looks for an update when it opens, and runs it from the next
start.

## Install

```bash
npx crosstive add updates
npm install
npx crosstive updates key
```

The last command makes the key that signs your updates and prints what to add to
`crosstive.json`:

```json
{
  "updates": {
    "url": "https://updates.example.com",
    "publicKey": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAE..."
  }
}
```

Build the app again and release it in the store once. After that, for each update:

```bash
npx crosstive updates export ios android
```

Upload what it wrote to `build/updates/` to your host. An app whose native projects you
maintain by hand runs `pod install` and `npx crosstive doctor`, which names what to add.

Examples and behavior are in the
[documentation](https://crosstive.hyo.dev/modules/updates). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/updates/generated/reference.md),
which is generated from the module's Rust spec.
