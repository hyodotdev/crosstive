# Location Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Location.

- **Android uses the platform's `LocationManager`**, so the module does not
  depend on Google Play services. Its answer takes up to half a minute indoors.
- **Android lint:** `current` checks the permission itself, which lint does not
  follow.
- **`address` is limited to the native platforms**: a browser has no lookup, and
  the module calls no service of its own.
