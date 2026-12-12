// The sections no one writes by hand, as Markdown. A page's HTML and
// `llms-full.txt` are both made from this text, so the two cannot differ.

import { commandInputs, releaseTag, usageOf } from "./content.mjs";
import { exceptionsOf, PLATFORMS, supportOf } from "./platforms.mjs";

/**
 * @typedef {object} Sources Data other tools produced.
 * @property {any} cli `crosstive schema --json` data.
 * @property {(module: string) => string} reference A module's `generated/reference.md`.
 * @property {(module: string) => any} spec A module's `spec.ir.json`.
 * @property {() => string[]} modules Directory names of the modules.
 */

const code = (text) => `\`${text}\``;

/** A GFM table. A `|` in a cell is escaped so it stays inside the cell. */
function table(head, rows) {
  const line = (cells) =>
    `| ${cells.map((cell) => String(cell).replaceAll("|", "\\|")).join(" | ")} |`;
  return [line(head), line(head.map(() => "---")), ...rows.map(line)].join(
    "\n",
  );
}

function flags(command, cli) {
  const schema = cli.commands[command];
  if (!schema) throw new Error(`The CLI has no command "${command}"`);
  const inputs = commandInputs(schema);
  const rows = (positional) =>
    inputs
      .filter((input) => input.positional === positional)
      .map((input) => [
        code(input.name),
        input.choices.length > 0
          ? input.choices.map(code).join(" | ")
          : input.type,
        `${input.description}${input.required && !positional ? " Required." : ""}`,
      ]);
  const parts = ["## Usage", `\`\`\`\n${usageOf(command, schema)}\n\`\`\``];
  if (rows(true).length > 0) {
    parts.push(
      "### Arguments",
      table(["Argument", "Value", "Meaning"], rows(true)),
    );
  }
  parts.push("### Flags", table(["Flag", "Value", "Meaning"], rows(false)));
  return parts.join("\n\n");
}

/** `ios.bundleIdentifier`-style rows for every key of a JSON Schema object. */
function configRows(schema, required, prefix = "") {
  return Object.entries(schema.properties ?? {}).flatMap(([key, property]) => {
    const path = `${prefix}${key}`;
    if (property.properties) return configRows(property, [], `${path}.`);
    return [
      [
        code(path),
        property.type ?? "",
        `${property.description ?? ""}${required.includes(path) ? " Required." : ""}`,
      ],
    ];
  });
}

const MISSING = `Where the table shows –, a call does not crash the app: a value is ${code("null")}, an event never fires, and a Promise rejects with the code ${code("unavailable")}.`;
const SUPPORT = { all: "✓", part: "In part", none: "–" };
const supportCells = (spec) =>
  supportOf(spec).map(({ support }) => SUPPORT[support]);

/** Where a module works, and the members that work in fewer places. */
function modulePlatforms(spec) {
  const exceptions = exceptionsOf(spec);
  const rows = [
    [code(spec.name), ...supportCells(spec)],
    ...exceptions.map(({ name, works }) => [
      code(`${spec.name}.${name}`),
      ...works.map((yes) => (yes ? SUPPORT.all : SUPPORT.none)),
    ]),
  ];
  return [
    "## Platforms",
    table(["", ...Object.values(PLATFORMS)], rows),
    `Importing ${code(spec.name)} is safe on every platform. ${MISSING}`,
  ].join("\n\n");
}

const RENDERERS = {
  // The file's first line is the generated-file comment; a page does not need it.
  api: (module, { reference, spec }) =>
    `${modulePlatforms(spec(module))}\n\n${reference(module)
      .replace(/^<!--[\s\S]*?-->\s*/u, "")
      .trim()}`,
  platforms: (_, { modules, spec }) =>
    `## Platforms\n\n${table(
      ["Module", ...Object.values(PLATFORMS)],
      modules().map((module) => [
        `[${spec(module).name}](/modules/${module}#platforms)`,
        ...supportCells(spec(module)),
      ]),
    )}\n\n**In part** means that some members do not work there; the module's page names them. Importing a module is safe on every platform. ${MISSING}`,
  flags: (command, { cli }) => flags(command, cli),
  config: (_, { cli }) =>
    `## Keys\n\n${table(
      ["Key", "Type", "Meaning"],
      configRows(cli.config, cli.config.required ?? []),
    )}`,
  "exit-codes": (_, { cli }) =>
    `## Exit codes\n\n${table(
      ["Code", "Meaning"],
      cli.exitCodes.map((exit) => [code(exit.code), exit.meaning]),
    )}`,
  "error-codes": (_, { cli }) =>
    `## Error codes\n\n${table(
      ["Code", "Meaning"],
      cli.errorCodes.map((error) => [code(error.code), error.meaning]),
    )}`,
  findings: (_, { cli }) =>
    `## Finding IDs\n\n${table(
      ["ID", "Level", "What it prevents"],
      cli.findings.map((finding) => [
        code(finding.id),
        finding.level,
        finding.prevents,
      ]),
    )}`,
};

/**
 * A page's whole Markdown: what its author wrote, then its generated sections.
 * @param {import("./content.mjs").Page} page
 * @param {Sources} sources
 */
export function pageMarkdown(page, sources) {
  return [
    page.body,
    ...page.generated.map(({ kind, argument }) =>
      RENDERERS[kind](argument, sources),
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Release cards as Markdown, for readers that do not render the site.
 * @param {any[]} cards `content/updates.json`
 * @param {string} repository
 */
export function cardsMarkdown(cards, repository) {
  return cards
    .map((card) =>
      [
        `## ${card.title} (${card.date})`,
        card.summary,
        ...(card.example ? [card.example] : []),
        ...card.sections.map(
          (section) =>
            `### ${section.title}\n\n${section.items.map((item) => `- ${item}`).join("\n")}`,
        ),
        `### [Package Releases ${card.version}](${repository}/releases/tag/${encodeURIComponent(releaseTag(card.version))})\n\n${card.packages
          .map((name) => `- \`${name}\``)
          .join("\n")}`,
      ].join("\n\n"),
    )
    .join("\n\n");
}
