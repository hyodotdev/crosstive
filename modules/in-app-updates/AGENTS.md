# InAppUpdates Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to InAppUpdates.

- **Verify** with an internal test track: install an older version from Google
  Play, publish a newer one, and open the app. A development build cannot check
  for updates, which is the only case that runs without one.
