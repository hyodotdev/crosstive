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
 * @property {() => any} ui The components' props and the theme's colors, `src/generated/ui.json`.
 * @property {(component: string) => string} example The source of a component's example.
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

/** A doc comment as the inside of a table cell. */
const cell = (text) =>
  text.replace(/\n\n+/gu, "<br><br>").replace(/\s+/gu, " ");

/** One documented type: a table of its properties. */
function typeTable({ name, description, extends: others, props }, heading) {
  // What the package hands to the app is always there.
  const given = !/(?:Context|Controller|Handle|Ref|State|Model|Theme)$/u.test(
    name,
  );
  return [
    heading ? `### ${name}` : "",
    description,
    others.length > 0 ? `Takes ${others.map(code).join(" and ")} too.` : "",
    // The type is above the text: beside it, a long one pushed the text away.
    table(
      ["Name", "Type and meaning"],
      props.map((prop) => [
        code(prop.name),
        [
          code(prop.type),
          [
            prop.required && given ? "Required." : "",
            cell(prop.description),
            prop.default ? `Default: ${code(prop.default)}.` : "",
          ]
            .filter(Boolean)
            .join(" "),
        ]
          .filter(Boolean)
          .join("<br>"),
      ]),
    ),
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** The props of a component, then the types its props use. */
function props(component, { ui }) {
  const documented = ui().components[component];
  if (!documented) throw new Error(`@crosstive/ui has no "${component}"`);
  const [main, ...rest] = documented.tables;
  const own = main?.name === `${component}Props`;
  if (!main) return "";
  return [
    ...(own ? ["## Props", typeTable(main, false)] : []),
    ...(rest.length > 0 || !own ? ["## Types"] : []),
    ...(own ? rest : documented.tables).map((one) => typeTable(one, true)),
  ].join("\n\n");
}

/** What to install for a component, and its example. */
function component(name, sources) {
  const { entry, libraries } = sources.ui().components[name] ?? {};
  if (!entry) throw new Error(`@crosstive/ui has no "${name}"`);
  const start = "[Set up `@crosstive/ui`](/ui#install-it)";
  return [
    "## Use it",
    libraries.length === 0
      ? `${start} once. The component needs nothing else.`
      : [
          `${start} once. This component also uses ${libraries.length > 1 ? "these libraries" : "this library"}, which bring native code, so build the app again after you install ${libraries.length > 1 ? "them" : "it"}:`,
          `\`\`\`bash\nnpm install ${libraries.join(" ")}\n\`\`\``,
          ...(libraries.includes("react-native-worklets")
            ? [
                "The first time, [set up animations and gestures](/ui#animations-and-gestures) too.",
              ]
            : []),
        ].join("\n\n"),
    `\`\`\`tsx\n${sources.example(name).trimEnd()}\n\`\`\``,
  ].join("\n\n");
}

const RENDERERS = {
  // The file's first line is the generated-file comment; a page does not need it.
  api: (module, { reference, spec }) =>
    `${modulePlatforms(spec(module))}\n\n${reference(module)
      .replace(/^<!--[\s\S]*?-->\s*/u, "")
      .trim()}`,
  props,
  ui: component,
  colors: (_, { ui }) =>
    `## Colors\n\n${table(
      ["Color", "Light, then dark", "Use"],
      ui().colors.map(({ name, light, dark, description }) => [
        code(name),
        `${code(light)}<br>${code(dark)}`,
        description,
      ]),
    )}`,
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
 * A component's page starts with its example, which the author's text explains.
 * @param {import("./content.mjs").Page} page
 * @param {Sources} sources
 */
export function pageMarkdown(page, sources) {
  const render = (sections) =>
    sections.map(({ kind, argument }) => RENDERERS[kind](argument, sources));
  return [
    ...render(page.generated.filter(({ kind }) => kind === "ui")),
    page.body,
    ...render(page.generated.filter(({ kind }) => kind !== "ui")),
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
