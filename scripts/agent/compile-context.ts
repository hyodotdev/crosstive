/**
 * Compiles knowledge/ into knowledge/_agent-context/context.md, and the docs
 * pages into the docs llms files (`bun run compile:ai`). Agents read project rules from AGENTS.md; context.md
 * is a shared reference for audits and on-demand reading.
 *
 * The output has no timestamp: the same sources compile to the same bytes, so
 * `--check` is a plain comparison.
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import {
  readNav,
  readPages,
  readSite,
  readSources,
  readUpdates,
} from "../../packages/docs/lib/content-files.mjs";
import { UPDATES_PAGE } from "../../packages/docs/lib/content.mjs";
import {
  cardsMarkdown,
  pageMarkdown,
} from "../../packages/docs/lib/generated.mjs";
import {
  CONTEXT_DIRECT_INPUTS,
  CONTEXT_DOCS_ROOT,
  CONTEXT_KNOWLEDGE_ROOTS,
  CONTEXT_OUTPUTS,
  repositoryRoot,
} from "./context-files.ts";

export type KnowledgeSection = keyof typeof CONTEXT_KNOWLEDGE_ROOTS;

export type KnowledgeFile = {
  section: KnowledgeSection;
  /** Repository-relative path with forward slashes. */
  path: string;
  content: string;
};

export type ProjectMetadata = {
  description: string;
  repositoryUrl: string;
  versions: Record<string, string>;
};

export type DocsPage = {
  url: string;
  title: string;
  description: string;
  /** The page as Markdown, generated sections included. */
  markdown: string;
};

/** The docs site as its sidebar orders it. */
export type DocsSection = { title: string; pages: DocsPage[] };

const SECTION_TITLES: Record<KnowledgeSection, string> = {
  internal: "Internal Rules (highest priority)",
  external: "External References",
  decisions: "Decisions",
};

const UNRELEASED = "0.0.0";

function withFinalNewline(content: string): string {
  return `${content.trimEnd()}\n`;
}

/** The first level-one heading, or the file name when the file has none. */
export function titleOf(file: KnowledgeFile): string {
  const heading = file.content.match(/^#\s+(.+?)\s*$/mu);
  return heading ? heading[1] : path.posix.basename(file.path, ".md");
}

function listMarkdownFiles(directory: string): string[] {
  if (!fs.existsSync(directory)) return [];

  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return listMarkdownFiles(entryPath);
    return entry.isFile() && entry.name.endsWith(".md") ? [entryPath] : [];
  });
}

export function readKnowledge(root: string = repositoryRoot): KnowledgeFile[] {
  const sections = Object.entries(CONTEXT_KNOWLEDGE_ROOTS) as [
    KnowledgeSection,
    string,
  ][];

  return sections.flatMap(([section, relativeRoot]) =>
    listMarkdownFiles(path.join(root, relativeRoot))
      .map((absolute) => ({
        section,
        path: path.relative(root, absolute).split(path.sep).join("/"),
        content: fs.readFileSync(absolute, "utf8"),
      }))
      // Byte order, so the result does not depend on the machine's locale.
      .sort((left, right) => (left.path < right.path ? -1 : 1)),
  );
}

export function readProjectMetadata(
  root: string = repositoryRoot,
): ProjectMetadata {
  const readJson = (relative: string): unknown =>
    JSON.parse(fs.readFileSync(path.join(root, relative), "utf8"));

  const rootPackage = readJson(CONTEXT_DIRECT_INPUTS.rootPackage) as {
    description?: string;
    repository?: { url?: string };
  };
  const repositoryUrl = rootPackage.repository?.url
    ?.replace(/^git\+/u, "")
    .replace(/\.git$/u, "");

  if (!rootPackage.description || !repositoryUrl) {
    throw new Error(
      `${CONTEXT_DIRECT_INPUTS.rootPackage} must set description and repository.url`,
    );
  }

  return {
    description: rootPackage.description,
    repositoryUrl,
    versions: readJson(CONTEXT_DIRECT_INPUTS.versions) as Record<
      string,
      string
    >,
  };
}

/** The docs pages in sidebar order; none when the site has no content. */
export function readDocs(root: string = repositoryRoot): DocsSection[] {
  const docs = path.join(root, CONTEXT_DOCS_ROOT);
  if (!fs.existsSync(path.join(docs, "content"))) return [];

  const site = readSite(docs);
  const sources = readSources(docs);
  const pages = new Map(readPages(docs).map((page) => [page.id, page]));

  return readNav(docs).map((section) => ({
    title: section.title,
    pages: section.pages.map((id) => {
      const page = pages.get(id);
      if (!page) throw new Error(`nav.json lists "${id}", which has no page`);

      const parts = [pageMarkdown(page, sources)];
      if (id === UPDATES_PAGE) {
        parts.push(cardsMarkdown(readUpdates(docs), site.repository));
      }
      return {
        url: `${site.url}${page.route}`,
        title: page.title,
        description: page.description,
        markdown: parts.filter(Boolean).join("\n\n"),
      };
    }),
  }));
}

export function compileContext(files: readonly KnowledgeFile[]): string {
  const lines = [
    "<!-- Generated by `cd scripts/agent && bun run compile:ai`. Do not edit. -->",
    "",
    "# Crosstive Agent Context",
    "",
    "Compiled from `knowledge/internal/`, `knowledge/external/`, and",
    "`knowledge/decisions/`. `internal/` wins whenever it disagrees with",
    "`external/`. Project instructions start at `AGENTS.md`.",
    "",
    "## Sources",
    "",
  ];

  for (const section of Object.keys(SECTION_TITLES) as KnowledgeSection[]) {
    const inSection = files.filter((file) => file.section === section);
    if (inSection.length === 0) continue;

    lines.push(`### ${SECTION_TITLES[section]}`, "");
    for (const file of inSection) {
      lines.push(`- \`${file.path}\`: ${titleOf(file)}`);
    }
    lines.push("");
  }

  for (const file of files) {
    lines.push(
      "---",
      "",
      `<!-- Source: ${file.path} -->`,
      "",
      file.content.trim(),
      "",
    );
  }

  return withFinalNewline(lines.join("\n"));
}

function statusLine(versions: Record<string, string>): string {
  const released = Object.entries(versions).filter(
    ([, version]) => version !== UNRELEASED,
  );

  return released.length === 0
    ? "Status: pre-release. No package is published yet."
    : `Versions: ${released.map(([name, version]) => `${name} ${version}`).join(", ")}.`;
}

function llmsHeader(metadata: ProjectMetadata): string[] {
  return [
    "# Crosstive",
    "",
    `> ${metadata.description}`,
    "",
    statusLine(metadata.versions),
    "",
  ];
}

/** An index of the docs pages. A reader that wants a page's text fetches it. */
export function compileLlmsQuick(
  metadata: ProjectMetadata,
  docs: readonly DocsSection[] = [],
): string {
  const lines = llmsHeader(metadata);

  for (const section of docs) {
    lines.push(`## ${section.title}`, "");
    for (const page of section.pages) {
      lines.push(`- [${page.title}](${page.url}): ${page.description}`);
    }
    lines.push("");
  }

  // The decision records explain why and keep the history of commands that
  // are gone, so an agent gets a link to them, not their text.
  lines.push(
    "## Repository",
    "",
    `- [Source](${metadata.repositoryUrl})`,
    `- [Decision records](${metadata.repositoryUrl}/blob/main/${CONTEXT_KNOWLEDGE_ROOTS.decisions}/README.md): why each design was chosen; the pages above say what is current`,
    "",
  );

  return withFinalNewline(lines.join("\n"));
}

/** Every docs page in full, and nothing else. */
export function compileLlmsFull(
  metadata: ProjectMetadata,
  docs: readonly DocsSection[] = [],
): string {
  const lines = [
    ...llmsHeader(metadata),
    `Source: ${metadata.repositoryUrl}`,
    "",
  ];

  for (const page of docs.flatMap((section) => section.pages)) {
    lines.push(
      "---",
      "",
      `# ${page.title}`,
      "",
      `Page: ${page.url}`,
      "",
      page.description,
      "",
      page.markdown,
      "",
    );
  }

  return withFinalNewline(lines.join("\n"));
}

/** Every generated file, keyed by repository-relative path. */
export function compileOutputs(
  root: string = repositoryRoot,
): Record<string, string> {
  const files = readKnowledge(root);
  const metadata = readProjectMetadata(root);
  const docs = readDocs(root);

  return {
    [CONTEXT_OUTPUTS.context]: compileContext(files),
    [CONTEXT_OUTPUTS.llmsQuick]: compileLlmsQuick(metadata, docs),
    [CONTEXT_OUTPUTS.llmsFull]: compileLlmsFull(metadata, docs),
  };
}

/** Outputs whose checked-in content differs from a fresh compile. */
export function findStaleOutputs(root: string = repositoryRoot): string[] {
  return Object.entries(compileOutputs(root))
    .filter(([relative, content]) => {
      const target = path.join(root, relative);
      return (
        !fs.existsSync(target) || fs.readFileSync(target, "utf8") !== content
      );
    })
    .map(([relative]) => relative);
}

export function writeOutputs(root: string = repositoryRoot): string[] {
  const stale = findStaleOutputs(root);
  const outputs = compileOutputs(root);

  for (const relative of stale) {
    const target = path.join(root, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, outputs[relative]);
  }

  return stale;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.argv.includes("--check")) {
    const stale = findStaleOutputs();
    if (stale.length === 0) {
      console.log("Compiled agent context: current.");
    } else {
      console.error(
        "Compiled agent context is stale. Run `cd scripts/agent && bun run compile:ai`:",
      );
      for (const relative of stale) console.error(`- ${relative}`);
      process.exitCode = 1;
    }
  } else {
    const written = writeOutputs();
    console.log(
      written.length === 0
        ? "Compiled agent context: already current."
        : `Compiled agent context: wrote ${written.join(", ")}.`,
    );
  }
}
