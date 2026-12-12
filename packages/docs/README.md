# @crosstive/docs

The Crosstive documentation site: Markdown pages rendered with React and Vite,
prerendered to one HTML file per route, and deployed to GitHub Pages on every push to `main`
by `.github/workflows/docs.yml`.

```bash
bun install            # repository root
cd packages/docs
bun run dev            # local server with reload
bun run build          # dist/client: prerendered pages, sitemap.xml, robots.txt
bun run preview        # serve dist/client
```

| Path       | Holds                                                          |
| ---------- | -------------------------------------------------------------- |
| `content/` | The pages, the sidebar (`nav.json`), and the release cards     |
| `lib/`     | How a Markdown file becomes a page; shared with the docs audit |
| `src/`     | The React shell                                                |
| `public/`  | Static files; `llms.txt` and `llms-full.txt` are generated     |

Module API references and CLI flag tables are generated from each module's
spec and from `crosstive schema --json`; a page names them in its front
matter. [`CONVENTION.md`](CONVENTION.md) explains how to add and write a page.

**Owner:** `packages/docs`. The canonical origin is in `site.json`.
