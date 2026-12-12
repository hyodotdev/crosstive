# Application Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Application.

- **The values come from the installed app**, not from `crosstive.json`, so an
  app that changes its native projects by hand still reads the truth.
- **The web has no installed app**, so `crosstive build web` writes the values of
  the iOS app into the page.
