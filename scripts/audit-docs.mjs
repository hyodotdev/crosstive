#!/usr/bin/env node

// Enforces knowledge/internal/07-docs-consistency.md: hand-written docs name
// only modules, members, codes, commands, flags, and pages that exist. It
// reads the docs pages and module READMEs and checks them against the IR
// snapshots and the CLI schema. It does not prove that prose is correct.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  commandInputs,
  parsePage,
  routeOf,
  slugger,
} from "../packages/docs/lib/content.mjs";
import { readSources } from "../packages/docs/lib/content-files.mjs";
import {
  cardsMarkdown,
  pageMarkdown,
} from "../packages/docs/lib/generated.mjs";
import { facadeName, platformLine } from "../packages/docs/lib/platforms.mjs";

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..");

const DOCS = "packages/docs";

/** Codes the runtime throws for every module; see the spec convention. */
const FRAMEWORK_ERROR_CODES = Object.freeze(["unavailable", "internal"]);

/** Section titles of a release card, in the order they appear. */
export const CARD_SECTIONS = Object.freeze([
  /^Spec \d+\.\d+\.\d+$/u,
  /^Runtime and CLI$/u,
  /^Modules$/u,
  /^Integration notes$/u,
]);

/** Most words a card's summary may have. */
const SUMMARY_WORDS = 50;

/** Flags the parser handles before any command. */
const GLOBAL_FLAGS = Object.freeze(["--help", "--version"]);

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/u;

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** `LengthTooLarge` → `length-too-large`: a variant as JavaScript sees it. */
export const kebab = (pascal) =>
  pascal.replace(/(?<!^)([A-Z])/gu, "-$1").toLowerCase();

/** Compares two `x.y.z` versions: negative, zero, or positive. */
function compareVersions(left, right) {
  const parts = (version) => version.split(".").map(Number);
  const [a, b] = [parts(left), parts(right)];
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/**
 * What the docs may name: each implemented or specified module by its
 * TypeScript name, with its package, members, exported names, and codes.
 */
function readModules(root) {
  const modulesRoot = path.join(root, "modules");
  if (!fs.existsSync(modulesRoot)) return [];
  return fs
    .readdirSync(modulesRoot, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        fs.existsSync(path.join(modulesRoot, entry.name, "spec.ir.json")),
    )
    .map((entry) => {
      const directory = path.join(modulesRoot, entry.name);
      const ir = readJson(path.join(directory, "spec.ir.json"));
      const manifest = readJson(path.join(directory, "package.json"));
      const status = path.join(directory, "crosstive-module.json");
      const named = (key) => (ir[key] ?? []).map((item) => item.name);
      return {
        directory: entry.name,
        name: ir.name,
        package: manifest.name,
        version: manifest.version,
        worksOn: platformLine(ir),
        // A module still at its spec has nothing to document yet.
        implemented:
          fs.existsSync(status) && readJson(status).status === "implemented",
        members: new Map(
          ir.members.map((member) => [facadeName(member), member]),
        ),
        exports: [
          ir.name,
          ...named("records"),
          ...named("enums"),
          ...named("errors"),
          ...(ir.views ?? []).flatMap(({ name }) => [
            name,
            `${name}Events`,
            `${name}Handle`,
          ]),
        ],
        enums: new Map(
          (ir.enums ?? []).map((one) => [
            one.name,
            one.variants.map((variant) => kebab(variant.name)),
          ]),
        ),
        errorCodes: (ir.errors ?? []).flatMap((error) =>
          error.variants.map((variant) => kebab(variant.name)),
        ),
      };
    });
}

/** The packages that are not modules: npm name and entry file. */
const PACKAGE_ENTRIES = Object.freeze({
  crosstive: "packages/core/src/index.ts",
  "@crosstive/router": "packages/router/src/index.ts",
  "@crosstive/router/drawer": "packages/router/src/drawer.tsx",
  "@crosstive/router/native-tabs": "packages/router/src/native-tabs.tsx",
});

/** `@crosstive/ui` and its many subpaths, as its `package.json` lists them. */
function uiEntries(root) {
  const manifest = path.join(root, "packages/ui/package.json");
  if (!fs.existsSync(manifest)) return [];
  return Object.entries(readJson(manifest).exports)
    .filter(([, entry]) => entry.types)
    .map(([subpath, entry]) => [
      `@crosstive/ui${subpath.slice(1)}`,
      path.join("packages/ui", entry.types),
    ]);
}

/** Names an entry file exports: its declarations and its `export {}` lists. */
export function exportedNames(source) {
  const declared = [
    ...source.matchAll(
      /^export (?:declare )?(?:class|interface|type|function|const) (\w+)/gmu,
    ),
  ].map((match) => match[1]);
  const listed = [
    ...source.matchAll(/^export (?:type )?\{([^}]*)\}/gmu),
  ].flatMap((match) =>
    match[1]
      .split(",")
      .map((name) =>
        name
          .trim()
          .replace(/^type\s+/u, "")
          .split(/\s+as\s+/u)
          .at(-1),
      )
      .filter(Boolean),
  );
  return [...declared, ...listed];
}

/** Names a file exports, with those of the files it passes on whole. */
function exportsOf(file) {
  const source = fs.readFileSync(file, "utf8");
  const passedOn = [...source.matchAll(/^export \* from "(\.[^"]+)";/gmu)].map(
    ([, target]) =>
      ["", ".ts", ".tsx", "/index.ts"]
        .map((ending) => path.join(path.dirname(file), target + ending))
        .find((one) => fs.statSync(one, { throwIfNoEntry: false })?.isFile()),
  );
  return [
    ...exportedNames(source),
    ...passedOn.filter(Boolean).flatMap(exportsOf),
  ];
}

/** Exports of the packages that are not modules and exist under `root`. */
function readPackageExports(root) {
  return [...Object.entries(PACKAGE_ENTRIES), ...uiEntries(root)]
    .map(([name, entry]) => [name, path.join(root, entry)])
    .filter(([, entry]) => fs.existsSync(entry))
    .map(([name, entry]) => [name, exportsOf(entry)]);
}

/**
 * Splits Markdown into what each rule reads: fenced code blocks, and for the
 * rest of the text its code spans, links, and table header rows, each with
 * the line it is on.
 */
export function scan(text, firstLine = 1) {
  const result = {
    blocks: [],
    spans: [],
    links: [],
    headers: [],
    headings: [],
  };
  const lines = text.split("\n");
  let block = null;
  lines.forEach((line, index) => {
    const number = firstLine + index;
    const fence = line.match(/^\s*(```|~~~)\s*(\S*)/u);
    if (block) {
      if (fence && fence[1] === block.fence) {
        result.blocks.push(block);
        block = null;
      } else {
        block.lines.push({ number, text: line });
      }
      return;
    }
    if (fence) {
      block = { fence: fence[1], language: fence[2], line: number, lines: [] };
      return;
    }
    const heading = line.match(/^#{1,6}\s+(.*)$/u);
    if (heading) result.headings.push({ line: number, text: heading[1] });
    for (const span of line.matchAll(/`([^`]+)`/gu)) {
      result.spans.push({ line: number, text: span[1] });
    }
    for (const link of line.matchAll(/\]\(([^)\s]+)\)/gu)) {
      result.links.push({ line: number, target: link[1] });
    }
    const next = lines[index + 1] ?? "";
    if (line.trim().startsWith("|") && /^\s*\|[\s:|-]+\|\s*$/u.test(next)) {
      const cells = (row) =>
        row
          .split("|")
          .slice(1, -1)
          .map((cell) => cell.trim());
      result.headers.push({
        line: number,
        cells: cells(line),
        firstRow: cells(lines[index + 2] ?? ""),
      });
    }
  });
  if (block) result.blocks.push(block);
  return result;
}

/** Every string a rule searches for code: block lines and code spans. */
const codeLines = (scanned) => [
  ...scanned.blocks.flatMap((block) =>
    block.lines.map((line) => ({ line: line.number, text: line.text })),
  ),
  ...scanned.spans,
];

/** R3: `Module.member` names a member the module's spec declares. */
function auditMembers(scanned, modules) {
  const problems = [];
  const byName = new Map(modules.map((module) => [module.name, module]));
  const pattern = new RegExp(
    `\\b(${[...byName.keys()].join("|")})\\.([A-Za-z_]\\w*)`,
    "gu",
  );
  if (byName.size === 0) return problems;
  for (const { line, text } of codeLines(scanned)) {
    for (const [, moduleName, member] of text.matchAll(pattern)) {
      if (!byName.get(moduleName).members.has(member)) {
        problems.push({
          line,
          rule: "R3",
          message: `\`${moduleName}.${member}\` is not a member of ${moduleName}`,
        });
      }
    }
  }
  return problems;
}

/** Modules a code block imports, by the packages its `from` clauses name. */
function importedModules(block, modules) {
  const text = block.lines.map((line) => line.text).join("\n");
  return modules.filter((module) =>
    new RegExp(`from\\s+["']${module.package}["']`, "u").test(text),
  );
}

/**
 * R4: in a block that imports a module, an error code compared with
 * `.code ===` and an enum value passed to a member exist in that module.
 */
function auditCodes(scanned, modules) {
  const problems = [];
  for (const block of scanned.blocks) {
    const imported = importedModules(block, modules);
    if (imported.length === 0) continue;
    const codes = [
      ...FRAMEWORK_ERROR_CODES,
      ...imported.flatMap((module) => module.errorCodes),
    ];
    for (const { number, text } of block.lines) {
      for (const [, code] of text.matchAll(
        /\.code\s*[!=]==?\s*["']([^"']+)["']/gu,
      )) {
        if (!codes.includes(code)) {
          problems.push({
            line: number,
            rule: "R4",
            message: `\`${code}\` is not an error code of ${imported.map((module) => module.name).join(" or ")}`,
          });
        }
      }
      for (const module of imported) {
        const call = new RegExp(`\\b${module.name}\\.(\\w+)\\(([^)]*)`, "gu");
        for (const [, member, args] of text.matchAll(call)) {
          const params = module.members.get(member)?.params ?? [];
          args.split(",").forEach((argument, index) => {
            const type = params[index]?.type;
            const literal = argument.trim().match(/^["']([^"']*)["']$/u);
            if (type?.kind !== "enum" || !literal) return;
            if (!module.enums.get(type.name)?.includes(literal[1])) {
              problems.push({
                line: number,
                rule: "R4",
                message: `\`${literal[1]}\` is not a value of ${type.name}`,
              });
            }
          });
        }
      }
    }
  }
  return problems;
}

/**
 * R7: an import from `crosstive` or `@crosstive/*` names a package that
 * exists, a module or one of `PACKAGE_ENTRIES`, and names it exports. A page may import a package it scaffolds with
 * `crosstive module new`.
 */
function auditImports(scanned, modules, packageExports, text) {
  const problems = [];
  const scaffolded = [
    ...text.matchAll(/crosstive module new ([a-z0-9-]+)/gu),
  ].map((match) => `@crosstive/${match[1]}`);
  const exportsOf = new Map([
    ...packageExports,
    ...modules.map((module) => [module.package, module.exports]),
  ]);
  for (const block of scanned.blocks) {
    for (const { number, text: line } of block.lines) {
      const statement = line.match(
        /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+["'](crosstive|@crosstive\/[^"']+)["']/u,
      );
      if (!statement) continue;
      const [, names, source] = statement;
      if (scaffolded.includes(source)) continue;
      const exported = exportsOf.get(source);
      if (!exported) {
        problems.push({
          line: number,
          rule: "R7",
          message: `\`${source}\` is not a package in this repository`,
        });
        continue;
      }
      for (const name of names.split(",")) {
        const imported = name
          .trim()
          .replace(/^type\s+/u, "")
          .split(/\s+as\s+/u)[0];
        if (imported && !exported.includes(imported)) {
          problems.push({
            line: number,
            rule: "R7",
            message: `\`${source}\` does not export \`${imported}\``,
          });
        }
      }
    }
  }
  return problems;
}

/** R7: a module's page adds every module its examples import, so a copied one runs. */
function auditInstalls(scanned, modules, text, id) {
  if (!id.startsWith("modules/")) return [];
  const added = [...text.matchAll(/npx crosstive add ([^\n`]+)/gu)].flatMap(
    ([, names]) => names.split(/\s+/u),
  );
  return scanned.blocks
    .flatMap((block) => block.lines)
    .flatMap(({ number, text: line }) => {
      const [, name] = line.match(/from\s+["']@crosstive\/([^"']+)["']/u) ?? [];
      const missing =
        modules.some((module) => module.directory === name) &&
        !added.includes(name);
      return missing
        ? [
            {
              line: number,
              rule: "R7",
              message: `the page imports \`@crosstive/${name}\` without \`npx crosstive add ${name}\``,
            },
          ]
        : [];
    });
}

/** R8: a block shows the platform guard for an async member some platform lacks; it rejects there. */
function auditPlatformGuards(scanned, modules) {
  const problems = [];
  for (const block of scanned.blocks) {
    const text = block.lines.map((line) => line.text).join("\n");
    if (/\bPlatform\.(?:OS|isTV)\b/u.test(text)) continue;
    for (const module of modules) {
      for (const [name, member] of module.members) {
        if (!member.platforms || member.kind !== "async") continue;
        const call = block.lines.find((line) =>
          new RegExp(`\\b${module.name}\\.${name}\\(`, "u").test(line.text),
        );
        if (call) {
          problems.push({
            line: call.number,
            rule: "R8",
            message: `\`${module.name}.${name}\` runs on ${member.platforms.join(", ")} only; guard the call with \`Platform.OS\` or \`Platform.isTV\``,
          });
        }
      }
    }
  }
  return problems;
}

/** Commands, flags, error codes, and finding IDs the docs name exist. */
function auditCli(scanned, cli) {
  const problems = [];
  const commands = Object.keys(cli.commands);
  const flagsOf = (command) =>
    commandInputs(cli.commands[command])
      .filter((input) => !input.positional)
      .map((input) => input.name);
  const everyFlag = new Set([...GLOBAL_FLAGS, ...commands.flatMap(flagsOf)]);
  const errorCodes = cli.errorCodes.map((error) => error.code);
  const findings = cli.findings.map((finding) => finding.id);
  const areas = [...new Set(findings.map((id) => id.split("/")[0]))];

  for (const { line, text } of codeLines(scanned)) {
    // `crosstive <command> [flags]`, once per place the command is typed.
    for (const typed of text.matchAll(
      /\bcrosstive((?:\s+[a-z][a-z-]*)+)(.*)$/gu,
    )) {
      const words = typed[1].trim().split(/\s+/u);
      const command = commands.find(
        (candidate) =>
          candidate === words.slice(0, candidate.split(" ").length).join(" "),
      );
      if (!command) {
        problems.push({
          line,
          rule: "CLI",
          message: `\`crosstive ${words[0]}\` is not a command`,
        });
        continue;
      }
      // A command that hands arguments to a tool takes that tool's flags too.
      const inputs = commandInputs(cli.commands[command]);
      if (inputs.some((input) => input.key === "arguments")) continue;
      const allowed = [...GLOBAL_FLAGS, ...flagsOf(command)];
      // Flags up to the end of this command, not of a later one on the line.
      const rest = typed[2].split(/&&|\||;|#/u)[0];
      for (const [flag] of rest.matchAll(/--[a-z][a-z-]*/gu)) {
        if (!allowed.includes(flag)) {
          problems.push({
            line,
            rule: "CLI",
            message: `\`crosstive ${command}\` has no \`${flag}\` flag`,
          });
        }
      }
    }
  }
  for (const { line, text } of scanned.spans) {
    if (/^--[a-z][a-z-]*$/u.test(text) && !everyFlag.has(text)) {
      problems.push({
        line,
        rule: "CLI",
        message: `no command has a \`${text}\` flag`,
      });
    }
    if (
      /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/u.test(text) &&
      !errorCodes.includes(text)
    ) {
      problems.push({
        line,
        rule: "CLI",
        message: `\`${text}\` is not an error code of the CLI`,
      });
    }
    // A directory is written with a trailing slash, so `area/name` is an ID.
    const finding = text.match(/^([a-z]+)\/[a-z0-9-]+$/u);
    if (finding && areas.includes(finding[1]) && !findings.includes(text)) {
      problems.push({
        line,
        rule: "CLI",
        message: `\`${text}\` is not a finding ID of \`crosstive doctor\``,
      });
    }
  }
  for (const block of scanned.blocks) {
    for (const { number, text } of block.lines) {
      const id = text.match(/"id":\s*"([^"]+)"/u)?.[1];
      if (id && areas.includes(id.split("/")[0]) && !findings.includes(id)) {
        problems.push({
          line: number,
          rule: "CLI",
          message: `\`${id}\` is not a finding ID of \`crosstive doctor\``,
        });
      }
      const code = text.match(/"code":\s*"([A-Z_]+)"/u)?.[1];
      if (code && !errorCodes.includes(code)) {
        problems.push({
          line: number,
          rule: "CLI",
          message: `\`${code}\` is not an error code of the CLI`,
        });
      }
    }
  }
  return problems;
}

/**
 * R12: flag and member tables are generated, never written into a page. Such
 * a table has one of these headers over a first column of code.
 */
function auditHandWrittenTables(scanned) {
  return scanned.headers
    .filter(
      ({ cells, firstRow }) =>
        ["Flag", "Member", "Method"].includes(cells[0]) &&
        (firstRow[0] ?? "").startsWith("`"),
    )
    .map(({ line, cells }) => ({
      line,
      rule: "R12",
      message: `a \`${cells[0]}\` table is written by hand; use a generated section`,
    }));
}

/** R5: every internal link leads to a page, and its anchor to a heading. */
function auditLinks(scanned, ownRoute, anchorsByRoute, publicFiles) {
  const problems = [];
  for (const { line, target } of scanned.links) {
    if (/^(?:https?:|mailto:)/u.test(target)) continue;
    if (!/^[/#]/u.test(target)) {
      problems.push({
        line,
        rule: "R5",
        message: `link \`${target}\` is relative; link a page by its route, such as \`/cli/build\``,
      });
      continue;
    }
    const [path, anchor] = target.split("#");
    const route = path || ownRoute;
    if (publicFiles.includes(route)) continue;
    const anchors = anchorsByRoute.get(route);
    if (!anchors) {
      problems.push({
        line,
        rule: "R5",
        message: `link \`${target}\` leads to no page`,
      });
    } else if (anchor && !anchors.includes(anchor)) {
      problems.push({
        line,
        rule: "R5",
        message: `\`${route}\` has no heading \`#${anchor}\``,
      });
    }
  }
  return problems;
}

/**
 * R9 and R10: release cards are well formed and name real packages.
 * @param {any[]} cards
 * @param {{version: string, packages: Set<string>}} release the tree's version and packages
 */
export function auditCards(cards, release) {
  const problems = [];
  const problem = (card, message) =>
    problems.push({
      line: 1,
      rule: "R9",
      message: `card \`${card.id}\`: ${message}`,
    });
  const seen = new Set();
  cards.forEach((card, index) => {
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(card.date ?? "")) {
      problem(card, "`date` must be a day as YYYY-MM-DD");
    } else if (
      !new RegExp(`^[a-z0-9]+(?:-[a-z0-9]+)*-${card.date}$`, "u").test(card.id)
    ) {
      problem(card, "`id` must be kebab-case and end in the card's date");
    }
    if (seen.has(card.id)) problem(card, "`id` is used by another card");
    seen.add(card.id);
    const previous = cards[index - 1];
    if (previous && previous.date < card.date) {
      problem(card, "cards are ordered newest first");
    }
    const words = (card.summary ?? "").split(/\s+/u).filter(Boolean).length;
    if (words === 0 || words > SUMMARY_WORDS) {
      problem(
        card,
        `the summary has ${words} words; write 1 to ${SUMMARY_WORDS}`,
      );
    }
    let position = -1;
    for (const section of card.sections ?? []) {
      const order = CARD_SECTIONS.findIndex((title) =>
        title.test(section.title),
      );
      if (order < 0) {
        problem(card, `\`${section.title}\` is not a card section`);
      } else if (order <= position) {
        problem(card, `section \`${section.title}\` is out of order`);
      }
      position = Math.max(position, order);
      if ((section.items ?? []).length === 0) {
        problem(card, `section \`${section.title}\` is empty`);
      }
    }
    if (!SEMVER.test(card.version ?? "")) {
      problem(card, "`version` needs a version such as 1.2.0");
    } else if (
      index === 0 &&
      compareVersions(card.version, release.version) < 0
    ) {
      // R10: the newest card cannot trail what the manifests already carry.
      problem(
        card,
        `the tree is at ${release.version}, after the card's ${card.version}`,
      );
    }
    if ((card.packages ?? []).length === 0) {
      problem(card, "`packages` lists what the release publishes; it is empty");
    }
    for (const name of card.packages ?? []) {
      if (!release.packages.has(name)) {
        problem(card, `\`${name}\` is not a package this repository publishes`);
      }
    }
  });
  return problems;
}

/**
 * Audits the docs under `root` and returns every problem as
 * `{file, line, rule, message}`.
 */
export function auditDocs(root = repositoryRoot) {
  const docs = path.join(root, DOCS);
  const content = path.join(docs, "content");
  const modules = readModules(root);
  const packageExports = readPackageExports(root);
  const cli = readJson(path.join(docs, "src/generated/cli.json"));
  const problems = [];
  const report = (file, found) =>
    problems.push(...found.map((one) => ({ file, ...one })));

  const files = fs
    .readdirSync(content, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
  const pages = files.map((file) => {
    const raw = fs.readFileSync(file, "utf8");
    const id = path
      .relative(content, file)
      .split(path.sep)
      .join("/")
      .slice(0, -3);
    const page = parsePage(id, raw);
    const firstLine = raw.slice(0, raw.indexOf(page.body)).split("\n").length;
    return {
      page,
      raw,
      file: path.relative(root, file).split(path.sep).join("/"),
      scanned: scan(page.body, firstLine),
    };
  });

  // The sidebar and the pages name each other exactly once.
  const nav = readJson(path.join(content, "nav.json"));
  const listed = nav.flatMap((section) => section.pages);
  const standalone = ["index", "404"];
  for (const id of listed) {
    if (!pages.some(({ page }) => page.id === id)) {
      report(`${DOCS}/content/nav.json`, [
        { line: 1, rule: "R5", message: `\`${id}\` has no content/${id}.md` },
      ]);
    }
  }
  for (const { page, file } of pages) {
    if (!listed.includes(page.id) && !standalone.includes(page.id)) {
      report(file, [
        {
          line: 1,
          rule: "R5",
          message: "the page is not listed in content/nav.json",
        },
      ]);
    }
  }

  // R12: every command and every module has its generated section.
  const generated = (kind) =>
    pages.flatMap(({ page }) =>
      page.generated
        .filter((one) => one.kind === kind)
        .map((one) => one.argument),
    );
  for (const command of Object.keys(cli.commands)) {
    if (!generated("flags").includes(command)) {
      report(`${DOCS}/content`, [
        {
          line: 1,
          rule: "R12",
          message: `no page has \`generated: flags ${command}\``,
        },
      ]);
    }
  }
  for (const module of modules.filter((one) => one.implemented)) {
    if (!generated("api").includes(module.directory)) {
      report(`${DOCS}/content`, [
        {
          line: 1,
          rule: "R12",
          message: `no page has \`generated: api ${module.directory}\``,
        },
      ]);
    }
    // npm shows this file, where no generated table can stand.
    const readme = `modules/${module.directory}/README.md`;
    const line = `**Works on:** ${module.worksOn}.`;
    if (!fs.readFileSync(path.join(root, readme), "utf8").includes(line)) {
      report(readme, [
        { line: 1, rule: "R12", message: `the README needs \`${line}\`` },
      ]);
    }
  }
  // Anchors come from the Markdown the site renders: the page's own headings
  // and those of its generated sections. A section that names nothing is
  // reported and left out.
  const sources = readSources(docs);
  const anchorsByRoute = new Map();
  for (const { page, file } of pages) {
    const known = page.generated.filter(({ kind, argument }) =>
      kind === "flags"
        ? argument in cli.commands
        : kind !== "api" ||
          fs.existsSync(
            path.join(root, "modules", argument, "generated/reference.md"),
          ),
    );
    report(
      file,
      page.generated
        .filter((section) => !known.includes(section))
        .map(({ kind, argument }) => ({
          line: 1,
          rule: "R12",
          message: `\`generated: ${kind} ${argument}\` names nothing that exists`,
        })),
    );
    const slug = slugger();
    anchorsByRoute.set(
      routeOf(page.id),
      scan(pageMarkdown({ ...page, generated: known }, sources)).headings.map(
        ({ text }) => slug(text),
      ),
    );
  }
  const publicDirectory = path.join(docs, "public");
  const publicFiles = fs.existsSync(publicDirectory)
    ? fs
        .readdirSync(publicDirectory, { recursive: true })
        .map((name) => `/${name}`)
    : [];

  for (const { page, file, raw, scanned } of pages) {
    report(file, [
      ...auditMembers(scanned, modules),
      ...auditCodes(scanned, modules),
      ...auditImports(scanned, modules, packageExports, raw),
      ...auditPlatformGuards(scanned, modules),
      ...auditInstalls(scanned, modules, raw, page.id),
      ...auditCli(scanned, cli),
      ...auditHandWrittenTables(scanned),
      ...auditLinks(scanned, routeOf(page.id), anchorsByRoute, publicFiles),
    ]);
  }

  // A module's README is hand-written too; its API lives in the spec.
  for (const module of modules) {
    const file = `modules/${module.directory}/README.md`;
    const readme = path.join(root, file);
    if (!fs.existsSync(readme)) continue;
    const raw = fs.readFileSync(readme, "utf8");
    const scanned = scan(raw);
    report(file, [
      ...auditMembers(scanned, modules),
      ...auditCodes(scanned, modules),
      ...auditImports(scanned, modules, packageExports, raw),
      ...auditPlatformGuards(scanned, modules),
      ...auditHandWrittenTables(scanned),
    ]);
  }

  const versions = readJson(path.join(root, "crosstive-versions.json"));
  const release = {
    version: versions.crosstive,
    packages: new Set([
      ...packageExports.map(([name]) => name),
      ...modules.map((module) => module.package),
    ]),
  };
  const cards = readJson(path.join(content, "updates.json"));
  report(`${DOCS}/content/updates.json`, [
    ...auditCards(cards, release),
    ...cards.flatMap((card) =>
      auditLinks(
        scan(cardsMarkdown([card], "https://github.com")),
        "/updates",
        anchorsByRoute,
        publicFiles,
      )
        // A card is data, so the problem names it instead of a line.
        .map((one) => ({
          ...one,
          line: 1,
          message: `card \`${card.id}\`: ${one.message}`,
        })),
    ),
  ]);

  return { pages: pages.length, problems };
}

function main() {
  const { pages, problems } = auditDocs();
  if (problems.length > 0) {
    console.error("Docs audit failed:\n");
    for (const { file, line, rule, message } of problems) {
      console.error(`- ${file}:${line}: ${rule}: ${message}`);
    }
    process.exitCode = 1;
    return;
  }
  console.log(`Docs audit passed: ${pages} pages.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  main();
}
