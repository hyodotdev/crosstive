# @crosstive/kakao-login

Sign in with Kakao, through KakaoTalk when it is installed and Kakao's web
page otherwise. Implemented in Swift and Kotlin on Kakao's SDK.

**Works on:** iOS, Android.

```ts
import { KakaoLogin } from "@crosstive/kakao-login";

const token = await KakaoLogin.signIn(); // null: the user closed the screen
if (token) {
  const profile = await KakaoLogin.profile();
  console.log(profile.id, token.accessToken); // your server checks the token
}
```

## Install

```bash
npx crosstive add kakao-login
npm install
```

Set the app key in `crosstive.json`, then build the app again: `npm run ios`
or `npm run android`.

The keys to set, the Kakao console steps, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/kakao-login). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/kakao-login/generated/reference.md),
which is generated from the module's Rust spec.
