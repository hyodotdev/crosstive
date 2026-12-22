# @crosstive/naver-login

Sign in with Naver through the Naver app or Naver's web page, implemented in Swift and Kotlin on Naver's SDK.

**Works on:** iOS, Android.

```ts
import { NaverLogin } from "@crosstive/naver-login";

const token = await NaverLogin.signIn(); // null: the user closed the screen
if (token) {
  const { id, email } = await NaverLogin.profile();
  console.log(id, email, token.accessToken); // your server checks the token
}
```

## Install

```bash
npx crosstive add naver-login
npm install
```

Set the client ID from Naver Developers in `crosstive.json`:

```json
{
  "ios": { "infoPlist": { "NidClientID": "<your client ID>" } },
  "android": { "values": { "naver_client_id": "<your client ID>" } }
}
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

What to register in Naver Developers, behavior, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/naver-login). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/naver-login/generated/reference.md),
which is generated from the module's Rust spec.
