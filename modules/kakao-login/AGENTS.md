# KakaoLogin Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to KakaoLogin.

- **SDKs:** `kakao-ios-sdk` as a Swift package (`KakaoSDKCommon`,
  `KakaoSDKAuth`, `KakaoSDKUser`) and `com.kakao.sdk:v2-user`, which is only
  in Kakao's Maven repository, declared in `crosstive-module.json`.
- **`null` means the user closed the screen or refused to agree**: the SDK's
  `Cancelled` client error and Kakao's `access_denied`.
- **KakaoTalk first, then the web page.** Any KakaoTalk failure except a
  cancel falls back to the web page, as Kakao's guide does. `webOnly` skips
  KakaoTalk and sends `prompt=login`, so the page asks for the account again.
- **iOS does not call `isKakaoTalkLoginAvailable`**, which is deprecated. It
  signs in with `UniversalLinkOnly`, for which the SDK reports `NotSupported`
  when KakaoTalk is missing; its default opens the download page in Safari.
- **iOS ends a KakaoTalk sign-in by itself** when the app comes back to the
  front and no `kakao<key>://oauth` URL arrives within a second. The SDK
  never answers in that case, and the module would stay `busy`.
- **The returning URL on iOS** comes from `RCTOpenURLNotification`; the
  module does not touch the AppDelegate.
- **Calls that need a user check the stored token first** and throw
  `not-signed-in`, because the iOS SDK reports a missing token as an unknown
  error.
- **`signOut` never fails.** The SDK deletes the tokens whether or not
  Kakao's server answers.
- **`shippingAddress` is the default address.** The SDK's
  `shippingAddress` call returns one address; another needs an ID that only
  Kakao's own address picker gives.
- **`serviceTerms` asks for `app_service_terms`**: every term of the app, with
  whether the user agreed.
- **R8 rules** are in `android/consumer-rules.pro`, which the generated
  Gradle file applies.
- **Verify:** the conformance suite needs a Kakao app key, a Kakao account,
  and a person; without them its cases are blocked.
