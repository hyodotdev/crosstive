# 0013: The docs site deploys to GitHub Pages from one workflow

## Status

Accepted. Approved by Hyo on 2026-12-09.
[ADR 0023](0023-release-workflow.md) replaces point 2 of the decision: it adds
a second workflow, the npm release.

## Context

The docs site was planned for Vercel. Vercel's free Hobby plan is limited to
personal, non-commercial use, and Crosstive is meant to run as an open source
project. The site is static: `bun run docs:build` writes one HTML file per
route and needs no server.

The repository held no workflow file at all. A deploy that runs on every merge
needs one, so the fixed decision "no GitHub Actions" had to change for this
case.

## Decision

1. **GitHub Pages hosts the docs site.** `.github/workflows/docs.yml` builds
   `packages/docs` and deploys `packages/docs/dist/client` on every push to
   `main`, and on a manual run.
2. **That workflow is the only one.** It builds and deploys the docs and does
   nothing else: no checks, no package release. `bun run audit:layout` fails
   on any other file under `.github/workflows/` or on `.github/actions/`.
   Checks and releases stay commands that run outside the repository.
3. **Actions are pinned to a commit**, with the release tag in a comment.
4. **The site keeps its clean URLs.** GitHub Pages serves `cli/prebuild.html`
   at `/cli/prebuild`. A route with pages below it, such as `/cli`, also gets
   `cli/index.html`, so the URL works whichever file the host picks first.
5. **The address stays `https://crosstive.hyo.dev`** (`packages/docs/site.json`),
   a custom domain set in the repository's Pages settings.

## Evidence

- The workflow passes `actionlint`.
- The workflow's build steps (`bun install --frozen-lockfile`,
  `bun run docs:build`) pass on a copy of the tree without `node_modules`,
  and the output holds every route, `404.html`, `sitemap.xml`, and
  `robots.txt`.
- The first deploy ran on 2026-12-20, once the repository was public. Every
  page of the sitemap answers at `https://crosstive.hyo.dev`.

## Consequences

- Before the first deploy, Hyo makes the repository public, sets Pages'
  source to "GitHub Actions", sets the custom domain, and points
  `crosstive.hyo.dev` at `hyodotdev.github.io` with a CNAME record.
- A docs deploy publishes no package, and a release still runs by hand.
- Supersedes the Vercel hosting named in the docs patterns and the deployment
  policy; `packages/docs/vercel.json` is removed.

## Alternatives

- **Vercel Hobby.** Free, but limited to non-commercial use.
- **Cloudflare Pages.** Free with a Git integration that builds without a
  workflow file; its terms for commercial use on the free plan were not
  checked. Not chosen because Hyo picked GitHub Pages.
- **GitHub Pages from a branch with committed build output.** Needs no
  workflow, but someone has to build and commit `dist/` by hand after every
  merge.
