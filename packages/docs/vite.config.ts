import fs from "node:fs";
import path from "node:path";

import react from "@vitejs/plugin-react";
import hljs from "highlight.js/lib/common";
import { Marked, type Token, type Tokens } from "marked";
import { defineConfig, type Plugin } from "vite";

import {
  docsRoot,
  readNav,
  readPages,
  readSources,
  readSpec,
  readUpdates,
} from "./lib/content-files.mjs";
import { parsePage, slugger, UPDATES_PAGE, type Page } from "./lib/content.mjs";
import { pageMarkdown } from "./lib/generated.mjs";
import { supportOf } from "./lib/platforms.mjs";
import type { Entry } from "./lib/search.mjs";
import type { ReleaseCard } from "./src/site";

/** What a code block's header calls its language. */
const LANGUAGE_LABELS: Record<string, string> = {
  bash: "Terminal",
  ts: "TypeScript",
  tsx: "TypeScript",
  json: "JSON",
  yaml: "YAML",
  rust: "Rust",
  swift: "Swift",
  kotlin: "Kotlin",
  xml: "XML",
  text: "Output",
};

const escapeHtml = (text: string) =>
  text.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");

/** A block with more lines than this gets an Expand button. */
const SHORT_BLOCK = 8;

/** A code block with its header. Colored at build time, so the browser loads no
 * highlighter. */
function codeBlock(text: string, lang?: string, label?: string) {
  const language = lang && hljs.getLanguage(lang) ? lang : undefined;
  const html =
    language && language !== "text"
      ? hljs.highlight(text, { language }).value
      : escapeHtml(text);
  const name = label ?? LANGUAGE_LABELS[lang ?? ""] ?? "Code";
  const expand =
    text.trimEnd().split("\n").length > SHORT_BLOCK
      ? '<button type="button" data-expand aria-label="Expand" title="Expand"></button>'
      : "";
  return `<figure class="code"><figcaption><span${label ? ' class="file"' : ""}>${name}</span><button type="button" data-copy>Copy</button>${expand}</figcaption><pre><code>${html}</code></pre></figure>\n`;
}

type Heading = Tokens.Heading & { id?: string };

/** Markdown to HTML. `tokensOf` gives each heading the id that links to it. */
const marked = new Marked({
  gfm: true,
  renderer: {
    // The words after the fence: the language, then `title="file"` for a file.
    code({ text, lang = "" }) {
      const file = /\btitle="([^"]+)"/u.exec(lang)?.[1];
      return codeBlock(text, lang.split(" ")[0], file && escapeHtml(file));
    },
    heading({ tokens, depth, id }: Heading) {
      const html = this.parser.parseInline(tokens);
      return `<h${depth} id="${id}"><a class="anchor" href="#${id}">${html}</a></h${depth}>\n`;
    },
    table(token) {
      // A wide table scrolls inside its own box instead of widening the page.
      const head = token.header
        .map((cell) => `<th>${this.parser.parseInline(cell.tokens)}</th>`)
        .join("");
      const rows = token.rows
        .map(
          (row) =>
            `<tr>${row.map((cell) => `<td>${this.parser.parseInline(cell.tokens)}</td>`).join("")}</tr>`,
        )
        .join("\n");
      return `<div class="table"><table><thead><tr>${head}</tr></thead><tbody>\n${rows}\n</tbody></table></div>\n`;
    },
  },
});

/** The parts of a page's Markdown, each heading with an id of its own. */
function tokensOf(markdown: string) {
  const slug = slugger();
  const tokens = marked.lexer(markdown);
  for (const token of tokens) {
    if (token.type === "heading") {
      const heading = token as Heading;
      heading.id = slug(marked.Parser.parseInline(heading.tokens));
    }
  }
  return tokens;
}

/** The words of a token, without its Markdown. */
function textOf(token: Token): string {
  if (token.type === "table") {
    const { header, rows } = token as Tokens.Table;
    return [header, ...rows]
      .flat()
      .map((cell) => cell.tokens.map(textOf).join(""))
      .join(" ");
  }
  if (token.type === "list") {
    return (token as Tokens.List).items.map(textOf).join(" ");
  }
  if ("tokens" in token && token.tokens) {
    return token.tokens.map(textOf).join("");
  }
  return "text" in token ? String(token.text) : " ";
}

/** Headings of a page for its "On this page" list. */
function headingsOf(markdown: string) {
  return tokensOf(markdown)
    .filter((token): token is Heading => token.type === "heading")
    .filter((token) => token.depth <= 3)
    .map((token) => ({
      id: token.id!,
      text: textOf(token),
      depth: token.depth,
    }));
}

/** A package in a code span leads to its page, where it has one. */
const PACKAGE_PAGES = new Map([
  ["@crosstive/router", "/guides/navigation"],
  ["@crosstive/ui", "/ui"],
  ...readPages()
    .filter((page) => page.id.startsWith("modules/"))
    .map((page): [string, string] => [
      page.id.replace("modules/", "@crosstive/"),
      page.route,
    ]),
]);

const cardHtml = (text: string) =>
  (marked.parseInline(text) as string).replace(
    /<code>([^<]+)<\/code>/gu,
    (code, name) => {
      const route = PACKAGE_PAGES.get(name);
      return route ? `<a href="${route}">${code}</a>` : code;
    },
  );

/** The cards of `updates.json` with their Markdown as HTML. */
function releaseCards(): ReleaseCard[] {
  return (readUpdates() as ReleaseCard[]).map((card) => ({
    ...card,
    summary: cardHtml(card.summary),
    example: card.example && (marked.parse(card.example) as string),
    sections: card.sections.map((section) => ({
      ...section,
      items: section.items.map(cardHtml),
    })),
  }));
}

/** What the search finds: each page's introduction, and each of its sections. */
function searchEntries(): Entry[] {
  const pages = new Map(readPages().map((page) => [page.id, page]));
  const sources = readSources();
  const entriesOf = (page: Page, tab: string): Entry[] => {
    const entry = (heading: string, id: string, text: string): Entry => ({
      tab,
      page: page.title,
      href: id ? `${page.route}#${id}` : page.route,
      heading,
      text,
    });
    const entries = [entry("", "", page.description)];
    for (const token of tokensOf(pageMarkdown(page, sources))) {
      if (token.type === "heading") {
        entries.push(entry(textOf(token), (token as Heading).id!, ""));
      } else {
        entries.at(-1)!.text += ` ${textOf(token)}`;
      }
    }
    if (page.id === UPDATES_PAGE) {
      for (const card of readUpdates() as ReleaseCard[]) {
        const items = card.sections.flatMap((section) => section.items);
        entries.push(
          entry(
            card.title,
            card.id,
            marked
              .lexer([card.summary, ...items].join(" "))
              .map(textOf)
              .join(""),
          ),
        );
      }
    }
    return entries.map((found) => ({
      ...found,
      text: found.text.replace(/\s+/gu, " ").trim(),
    }));
  };
  const sections = readNav();
  return [
    ...entriesOf(pages.get("index")!, sections[0].tab),
    ...sections.flatMap(({ tab, pages: ids }) =>
      ids.flatMap((id) => entriesOf(pages.get(id)!, tab)),
    ),
  ];
}

const SEARCH_INDEX = "virtual:search-index";
const RELEASE_CARDS = "virtual:release-cards";
const UPDATES = path.join(docsRoot, "content/updates.json");

const CLI_SCHEMA = path.join(docsRoot, "src/generated/cli.json");
const UI_REFERENCE = path.join(docsRoot, "src/generated/ui.json");
const uiExampleFile = (component: string) =>
  path.join(docsRoot, "../ui/examples", `${component}.tsx`);
const referenceFile = (module: string) =>
  path.join(docsRoot, "../../modules", module, "generated/reference.md");

/**
 * Imports of a Markdown file, converted at build time so the browser never
 * loads a Markdown parser:
 *
 * - `page.md?body`: the body and the generated sections as HTML, and their headings.
 * - `page.md?markdown`: the same as Markdown, for "Copy page".
 * - `page.md?meta`: a content page's id, route, and front matter, without the
 *   body, and where a module's page says it works.
 * - `file.tsx?code`: a source file as a code block.
 * - `virtual:release-cards`: the release cards, their texts as HTML.
 * - `virtual:search-index`: the sections the search finds.
 */
function markdown(): Plugin {
  return {
    name: "crosstive-markdown",
    resolveId(id) {
      return [RELEASE_CARDS, SEARCH_INDEX].includes(id) ? `\0${id}` : null;
    },
    load(id) {
      if (id === `\0${SEARCH_INDEX}`) {
        return `export default ${JSON.stringify(searchEntries())};`;
      }
      if (id === `\0${RELEASE_CARDS}`) {
        this.addWatchFile(UPDATES);
        return `export default ${JSON.stringify(releaseCards())};`;
      }
      const [file, query] = id.split("?");
      if (query === "code") {
        this.addWatchFile(file);
        const source = fs.readFileSync(file, "utf8").trimEnd();
        return `export default ${JSON.stringify(codeBlock(source, "tsx", path.basename(file)))};`;
      }
      if (
        !file.endsWith(".md") ||
        !["body", "markdown", "meta"].includes(query)
      )
        return null;
      const source = fs.readFileSync(file, "utf8");
      this.addWatchFile(file);
      const pageId = file.split("/content/")[1].slice(0, -".md".length);
      const page = parsePage(pageId, source);
      if (query !== "meta") {
        // Generated sections change with these files, not with the page.
        this.addWatchFile(CLI_SCHEMA);
        for (const { kind, argument } of page.generated) {
          if (kind === "api") this.addWatchFile(referenceFile(argument));
          if (kind === "ui") this.addWatchFile(uiExampleFile(argument));
          if (["ui", "props", "colors"].includes(kind))
            this.addWatchFile(UI_REFERENCE);
        }
        const text = pageMarkdown(page, readSources());
        const value =
          query === "markdown"
            ? `# ${page.title}\n\n${page.description}\n\n${text}\n`
            : {
                html: marked.parser(tokensOf(text)),
                headings: headingsOf(text),
              };
        return `export default ${JSON.stringify(value)};`;
      }
      const { body: _body, ...meta } = page;
      const module = page.generated.find(({ kind }) => kind === "api");
      const platforms = module && supportOf(readSpec(module.argument));
      return `export default ${JSON.stringify({ ...meta, platforms })};`;
    },
  };
}

export default defineConfig({
  plugins: [react(), markdown()],
  build: { emptyOutDir: true },
});
