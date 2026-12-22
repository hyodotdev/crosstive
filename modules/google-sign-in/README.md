# @crosstive/google-sign-in

Sign in with Google, implemented in Swift without Google's SDK and in Kotlin
with Android's Credential Manager.

**Works on:** iOS, Android.

```ts
import { GoogleSignIn } from "@crosstive/google-sign-in";

const user = await GoogleSignIn.signIn(); // null: the user closed Google's screen
console.log(user?.email, user?.idToken); // your server checks the token
```

## Install

```bash
npx crosstive add google-sign-in
npm install
```

Set `GIDClientID` under `ios.infoPlist` and `google_web_client_id` under
`android.values` in `crosstive.json`, then build the app again: `npm run ios`
or `npm run android`. The
[documentation](https://crosstive.hyo.dev/modules/google-sign-in) says which
OAuth clients to create in the Google Cloud console, and covers behavior and
platform differences. Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/google-sign-in/generated/reference.md),
which is generated from the module's Rust spec.
