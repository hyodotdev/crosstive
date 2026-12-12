# SecureStore Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to SecureStore.

- **Reading expo-secure-store is a file format, not an API.** iOS: generic
  passwords of the service `app:no-auth`, or `app` in old versions, with the key
  as data. Android: the preferences file `SecureStore`, JSON encrypted with the
  Keystore key that the entry names.
- **Verify the import** by installing an Expo app with a stored value and
  updating it to an app with this module, the same identifier, and the same
  signature. A conformance case cannot do that.
- **The web key is a non-extractable `CryptoKey`** in IndexedDB. It protects the
  files on disk, not against a script on the page; say so wherever the web is
  described.
