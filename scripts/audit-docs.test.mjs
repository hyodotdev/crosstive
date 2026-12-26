import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";

import {
  auditCards,
  auditDocs,
  exportedNames,
  kebab,
  scan,
} from "./audit-docs.mjs";

const DEVICE_IR = {
  name: "Device",
  kind: "platform",
  platforms: ["android", "ios"],
  members: [
    { name: "model", kind: "sync", params: [] },
    { name: "idfv_ios", kind: "sync", platforms: ["ios"], params: [] },
    { name: "battery_changed", kind: "event", params: [] },
    { name: "unlock_ios", kind: "async", platforms: ["ios"], params: [] },
    {
      name: "vibrate",
      kind: "sync",
      params: [{ name: "strength", type: { kind: "enum", name: "Strength" } }],
    },
  ],
  records: [{ name: "BatteryState", fields: [] }],
  enums: [
    { name: "Strength", variants: [{ name: "Light" }, { name: "VeryHeavy" }] },
  ],
  errors: [{ name: "DeviceError", variants: [{ name: "NotReady" }] }],
};

const CLI = {
  commands: {
    sync: {
      properties: {
        check: { type: "boolean", "x-flag": "--check" },
        json: { type: "boolean", "x-flag": "--json" },
      },
    },
    "modules list": {
      properties: { json: { type: "boolean", "x-flag": "--json" } },
    },
    start: {
      properties: {
        arguments: {
          type: "array",
          items: { type: "string" },
          "x-position": 0,
        },
        json: { type: "boolean", "x-flag": "--json" },
      },
    },
  },
  errorCodes: [{ code: "CONFIG_INVALID", meaning: "" }],
  exitCodes: [],
  findings: [{ id: "config/invalid", level: "error", prevents: "" }],
};

const page = (body, frontMatter = "") =>
  `---\ntitle: A page\ndescription: A page.\n${frontMatter}---\n\n${body}\n`;

const CARD = {
  id: "first-2027-01-15",
  date: "2027-01-15",
  title: "First",
  summary: "Adds the runtime.",
  sections: [{ title: "Runtime and CLI", items: ["Adds the runtime."] }],
  version: "1.0.0",
  packages: ["crosstive"],
};

/** A site with one module and two commands where every rule passes. */
function site(overrides = {}) {
  return {
    "crosstive-versions.json": { spec: "1.0.0", crosstive: "1.0.0" },
    "packages/core/src/index.ts":
      "export class CrosstiveError extends Error {}\nexport interface Subscription {}\n",
    "modules/device/spec.ir.json": DEVICE_IR,
    "modules/device/package.json": {
      name: "@crosstive/device",
      version: "1.0.0",
    },
    "modules/device/crosstive-module.json": { status: "implemented" },
    "modules/device/README.md": "# Device\n\n**Works on:** iOS, Android.\n",
    "modules/device/generated/reference.md":
      "## API reference\n\n#### `model`\n",
    "packages/docs/src/generated/cli.json": CLI,
    "packages/docs/public/llms.txt": "",
    "packages/docs/content/nav.json": [
      { title: "All", pages: ["device", "sync", "modules-list", "start"] },
    ],
    "packages/docs/content/updates.json": [CARD],
    "packages/docs/content/index.md": page("Start at [Device](/device)."),
    "packages/docs/content/404.md": page("Nothing here."),
    "packages/docs/content/device.md": page(
      "## Setup\n",
      "generated: api device\n",
    ),
    "packages/docs/content/sync.md": page("", "generated: flags sync\n"),
    "packages/docs/content/start.md": page("", "generated: flags start\n"),
    "packages/docs/content/modules-list.md": page(
      "",
      "generated: flags modules list\n",
    ),
    ...overrides,
  };
}

/** Writes `files` under a new directory and returns the audit's problems. */
function audit(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-docs-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(
      target,
      typeof content === "string" ? content : JSON.stringify(content),
    );
  }
  return auditDocs(root).problems.map(
    ({ file, line, rule, message }) => `${file}:${line}: ${rule}: ${message}`,
  );
}

/** Problems of a site whose home page has `body`. */
const auditHome = (t, body) =>
  audit(t, site({ "packages/docs/content/index.md": page(body) }));

const HOME = "packages/docs/content/index.md";
const fenced = (code) => `\`\`\`ts\n${code}\n\`\`\``;

test("reads the names a package passes on with export *", (t) => {
  const files = {
    "packages/ui/package.json": {
      exports: {
        ".": { types: "./src/index.ts" },
        "./calendar": { types: "./src/Calendar.tsx" },
        "./package.json": "./package.json",
      },
    },
    "packages/ui/src/index.ts": 'export * from "./Button";\n',
    "packages/ui/src/Button.tsx": "export function Button() {}\n",
    "packages/ui/src/Calendar.tsx": "export const Calendar = 1;\n",
  };
  const problems = audit(t, {
    ...site({
      [HOME]: page(
        fenced(
          'import { Button, Buton } from "@crosstive/ui";\nimport { Calendar } from "@crosstive/ui/calendar";',
        ),
      ),
    }),
    ...files,
  });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /Buton/u);
});

test("the repository's docs pass", () => {
  assert.deepEqual(auditDocs().problems, []);
});

test("a complete site passes", (t) => {
  assert.deepEqual(audit(t, site()), []);
});

test("a variant becomes the code JavaScript sees", () => {
  assert.equal(kebab("LengthTooLarge"), "length-too-large");
  assert.equal(kebab("Io"), "io");
});

test("scan separates code blocks from text and keeps line numbers", () => {
  const scanned = scan("Call `a`.\n\n```ts\nb();\n```\n\n[c](/d)\n", 10);
  assert.deepEqual(scanned.spans, [{ line: 10, text: "a" }]);
  assert.deepEqual(scanned.blocks[0].lines, [{ number: 13, text: "b();" }]);
  assert.deepEqual(scanned.links, [{ line: 16, target: "/d" }]);
});

test("R3: a member the spec does not declare is rejected", (t) => {
  assert.deepEqual(
    auditHome(
      t,
      "Call `Device.model` or `Device.onBatteryChanged`, not `Device.name`.",
    ),
    [`${HOME}:6: R3: \`Device.name\` is not a member of Device`],
  );
});

test("R3: an event is named by its `on` method, not by its spec name", (t) => {
  assert.deepEqual(auditHome(t, fenced("Device.batteryChanged(() => {});")), [
    `${HOME}:7: R3: \`Device.batteryChanged\` is not a member of Device`,
  ]);
});

test("R4: an error code the module does not have is rejected", (t) => {
  const code = [
    'import { Device, DeviceError } from "@crosstive/device";',
    'if (error.code === "not-ready") retry();',
    'if (error.code === "unavailable") skip();',
    'if (error.code === "not-found") stop();',
  ].join("\n");
  assert.deepEqual(auditHome(t, fenced(code)), [
    `${HOME}:10: R4: \`not-found\` is not an error code of Device`,
  ]);
});

test("R4: an enum value the spec does not declare is rejected", (t) => {
  const code = [
    'import { Device } from "@crosstive/device";',
    'Device.vibrate("very-heavy");',
    'Device.vibrate("medium");',
  ].join("\n");
  assert.deepEqual(auditHome(t, fenced(code)), [
    `${HOME}:9: R4: \`medium\` is not a value of Strength`,
  ]);
});

test("R4: a block that imports no module is not checked for codes", (t) => {
  assert.deepEqual(
    auditHome(t, fenced('if (error.code === "anything") stop();')),
    [],
  );
});

test("R5: a link to a missing page or heading is rejected", (t) => {
  const body = [
    "[ok](/device) [ok](/device#setup) [ok](/device#model) [ok](/sync#flags)",
    "[file](/llms.txt) [out](https://example.com)",
    "[gone](/nowhere) [anchor](/device#teardown) [relative](device.md)",
    "[own](#teardown)",
  ].join("\n");
  assert.deepEqual(auditHome(t, body), [
    `${HOME}:8: R5: link \`/nowhere\` leads to no page`,
    `${HOME}:8: R5: \`/device\` has no heading \`#teardown\``,
    `${HOME}:8: R5: link \`device.md\` is relative; link a page by its route, such as \`/cli/build\``,
    `${HOME}:9: R5: \`/\` has no heading \`#teardown\``,
  ]);
});

test("R5: the sidebar and the pages must name each other", (t) => {
  const problems = audit(
    t,
    site({
      "packages/docs/content/extra.md": page("Not in the sidebar."),
      "packages/docs/content/nav.json": [
        {
          title: "All",
          pages: ["device", "sync", "modules-list", "start", "missing"],
        },
      ],
    }),
  );
  assert.deepEqual(problems, [
    "packages/docs/content/nav.json:1: R5: `missing` has no content/missing.md",
    "packages/docs/content/extra.md:1: R5: the page is not listed in content/nav.json",
  ]);
});

test("R7: an import of a missing package or name is rejected", (t) => {
  const code = [
    'import { Device, DeviceError, BatteryState } from "@crosstive/device";',
    'import { CrosstiveError, type Subscription } from "crosstive";',
    'import { Device, Battery } from "@crosstive/device";',
    'import { Camera } from "@crosstive/camera";',
    'import { requireNativeModule } from "crosstive";',
    'import { View } from "react-native";',
  ].join("\n");
  assert.deepEqual(auditHome(t, fenced(code)), [
    `${HOME}:9: R7: \`@crosstive/device\` does not export \`Battery\``,
    `${HOME}:10: R7: \`@crosstive/camera\` is not a package in this repository`,
    `${HOME}:11: R7: \`crosstive\` does not export \`requireNativeModule\``,
  ]);
});

test("R7: a module's page adds the modules its examples import", (t) => {
  const file = "packages/docs/content/modules/other.md";
  const auditOther = (body) =>
    audit(
      t,
      site({
        [file]: page(body),
        "packages/docs/content/nav.json": [
          {
            title: "All",
            pages: ["device", "sync", "modules-list", "start", "modules/other"],
          },
        ],
      }),
    );
  const code = fenced('import { Device } from "@crosstive/device";');
  assert.deepEqual(auditOther(code), [
    `${file}:7: R7: the page imports \`@crosstive/device\` without \`npx crosstive add device\``,
  ]);
  const added = auditOther(`npx crosstive add device\n\n${code}`);
  assert.deepEqual(
    added.filter((problem) => problem.includes("R7")),
    [],
  );
});

test("R7: a page may import the module it scaffolds", (t) => {
  const body = [
    "```bash\nnpx crosstive module new camera --kind platform\n```",
    fenced('import { Camera } from "@crosstive/camera";'),
  ].join("\n\n");
  const cli = structuredClone(CLI);
  cli.commands["module new"] = {
    properties: { kind: { type: "string", "x-flag": "--kind" } },
  };
  const files = site({
    "packages/docs/src/generated/cli.json": cli,
    "packages/docs/content/index.md": page(
      body,
      "generated: flags module new\n",
    ),
  });
  assert.deepEqual(audit(t, files), []);
});

test("R8: an async platform-only member needs the platform guard", (t) => {
  const guarded = fenced(
    'if (Platform.OS === "ios") await Device.unlockIOS();',
  );
  const bare = fenced(
    "const id = Device.idfvIOS();\nawait Device.unlockIOS();",
  );
  assert.deepEqual(auditHome(t, `${guarded}\n\n${bare}`), [
    `${HOME}:12: R8: \`Device.unlockIOS\` runs on ios only; guard the call with \`Platform.OS\` or \`Platform.isTV\``,
  ]);
});

test("R9: a malformed release card is rejected", () => {
  const release = { version: "1.0.0", packages: new Set(["crosstive"]) };
  const messages = (card) =>
    auditCards([{ ...CARD, ...card }], release).map(
      (problem) => problem.message,
    );
  assert.deepEqual(auditCards([CARD], release), []);
  assert.deepEqual(messages({ date: "January 15" }), [
    "card `first-2027-01-15`: `date` must be a day as YYYY-MM-DD",
  ]);
  assert.deepEqual(messages({ id: "first" }), [
    "card `first`: `id` must be kebab-case and end in the card's date",
  ]);
  assert.deepEqual(messages({ summary: "word ".repeat(51) }), [
    "card `first-2027-01-15`: the summary has 51 words; write 1 to 50",
  ]);
  assert.deepEqual(
    messages({
      sections: [
        { title: "Modules", items: ["Adds Kv."] },
        { title: "Runtime and CLI", items: [] },
        { title: "Internals", items: ["Refactors."] },
      ],
    }),
    [
      "card `first-2027-01-15`: section `Runtime and CLI` is out of order",
      "card `first-2027-01-15`: section `Runtime and CLI` is empty",
      "card `first-2027-01-15`: `Internals` is not a card section",
    ],
  );
  assert.deepEqual(messages({ packages: [] }), [
    "card `first-2027-01-15`: `packages` lists what the release publishes; it is empty",
  ]);
  assert.deepEqual(
    messages({ version: "next", packages: ["crosstive", "@crosstive/camera"] }),
    [
      "card `first-2027-01-15`: `version` needs a version such as 1.2.0",
      "card `first-2027-01-15`: `@crosstive/camera` is not a package this repository publishes",
    ],
  );
});

test("R9: cards are unique and ordered newest first", () => {
  const older = { ...CARD, id: "older-2026-12-01", date: "2026-12-01" };
  const release = { version: "0.9.0", packages: new Set(["crosstive"]) };
  assert.deepEqual(auditCards([CARD, older], release), []);
  assert.deepEqual(
    auditCards([older, CARD, CARD], release).map((problem) => problem.message),
    [
      "card `first-2027-01-15`: cards are ordered newest first",
      "card `first-2027-01-15`: `id` is used by another card",
    ],
  );
});

test("R10: the newest card cannot trail the published version", (t) => {
  const files = site({
    "crosstive-versions.json": { spec: "1.0.0", crosstive: "1.1.0" },
  });
  assert.deepEqual(audit(t, files), [
    "packages/docs/content/updates.json:1: R9: card `first-2027-01-15`: the tree is at 1.1.0, after the card's 1.0.0",
  ]);
});

test("R12: a hand-written flag or member table is rejected", (t) => {
  const body = [
    "| Flag | Meaning |\n| --- | --- |\n| `--check` | Writes nothing |",
    "| Member | Returns |\n| --- | --- |\n| `model()` | `string` |",
    "| Member | Runs on |\n| --- | --- |\n| Synchronous | The JavaScript thread |",
  ].join("\n\n");
  assert.deepEqual(auditHome(t, body), [
    `${HOME}:6: R12: a \`Flag\` table is written by hand; use a generated section`,
    `${HOME}:10: R12: a \`Member\` table is written by hand; use a generated section`,
  ]);
});

test("R12: a module README may not carry a member table either", (t) => {
  const files = site({
    "modules/device/README.md":
      "# Device\n\n**Works on:** iOS, Android.\n\n| Member | Returns |\n| --- | --- |\n| `model()` | `string` |\n",
  });
  assert.deepEqual(audit(t, files), [
    "modules/device/README.md:5: R12: a `Member` table is written by hand; use a generated section",
  ]);
});

test("R5: a card's link has to lead somewhere", (t) => {
  const files = site({
    "packages/docs/content/updates.json": [
      { ...CARD, summary: "Adds [the runtime](/nowhere)." },
    ],
  });
  assert.deepEqual(audit(t, files), [
    "packages/docs/content/updates.json:1: R5: card `first-2027-01-15`: link `/nowhere` leads to no page",
  ]);
});

test("R12: a README has to say where its module works", (t) => {
  const files = site({ "modules/device/README.md": "# Device\n" });
  assert.deepEqual(audit(t, files), [
    "modules/device/README.md:1: R12: the README needs `**Works on:** iOS, Android.`",
  ]);
});

test("R12: every command and module needs its generated section", (t) => {
  const files = site({
    "packages/docs/content/device.md": page("## Setup\n"),
    "packages/docs/content/sync.md": page("", "generated: flags build\n"),
  });
  assert.deepEqual(audit(t, files), [
    "packages/docs/content:1: R12: no page has `generated: flags sync`",
    "packages/docs/content:1: R12: no page has `generated: api device`",
    "packages/docs/content/sync.md:1: R12: `generated: flags build` names nothing that exists",
  ]);
});

test("R12: a module still at its spec needs no page", (t) => {
  const files = site({
    "modules/device/crosstive-module.json": { status: "spec" },
    "packages/docs/content/device.md": page("## Setup\n"),
  });
  assert.deepEqual(audit(t, files), []);
});

test("CLI: a command or flag that does not exist is rejected", (t) => {
  const body = [
    "```bash",
    "npx crosstive sync --check --json",
    "npx crosstive modules list --json | jq .",
    "npx crosstive sync --clean",
    "npx crosstive run --device",
    "npx crosstive start --device mine",
    "npm install crosstive @crosstive/device",
    "```",
    "",
    "Pass `--check`, not `--dry-run`. Edit `crosstive.json` first.",
  ].join("\n");
  assert.deepEqual(auditHome(t, body), [
    `${HOME}:9: CLI: \`crosstive sync\` has no \`--clean\` flag`,
    `${HOME}:10: CLI: \`crosstive run\` is not a command`,
    `${HOME}:15: CLI: no command has a \`--dry-run\` flag`,
  ]);
});

test("CLI: an error code or finding ID that does not exist is rejected", (t) => {
  const body = [
    "It fails with `CONFIG_INVALID`, never `CONFIG_BROKEN`.",
    "`doctor` reports `config/invalid`, never `config/broken`. Files live in `config/`.",
    "",
    "```json",
    '{ "id": "config/missing", "error": { "code": "NOT_A_CODE" } }',
    "```",
  ].join("\n");
  assert.deepEqual(auditHome(t, body), [
    `${HOME}:6: CLI: \`CONFIG_BROKEN\` is not an error code of the CLI`,
    `${HOME}:7: CLI: \`config/broken\` is not a finding ID of \`crosstive doctor\``,
    `${HOME}:10: CLI: \`config/missing\` is not a finding ID of \`crosstive doctor\``,
    `${HOME}:10: CLI: \`NOT_A_CODE\` is not an error code of the CLI`,
  ]);
});

test("an entry file's exports are its declarations and its export lists", () => {
  assert.deepEqual(
    exportedNames(
      [
        "export class CrosstiveError extends Error {}",
        'export { Link, Redirect } from "./Link";',
        'export { useRouter, type RouterActions } from "./hooks";',
        'export { Screen as StackScreen } from "./navigators";',
        'export type { Href } from "./href";',
        "const hidden = 1;",
      ].join("\n"),
    ),
    [
      "CrosstiveError",
      "Link",
      "Redirect",
      "useRouter",
      "RouterActions",
      "StackScreen",
      "Href",
    ],
  );
});
