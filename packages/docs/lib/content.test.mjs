import assert from "node:assert/strict";
import { test } from "node:test";

import {
  commandInputs,
  parsePage,
  releaseTag,
  routeOf,
  slugger,
  usageOf,
} from "./content.mjs";

const CREATE = {
  required: ["dir"],
  properties: {
    yes: { type: "boolean", description: "Confirm.", "x-flag": "--yes" },
    dir: { type: "string", description: "Where.", "x-position": 0 },
    platform: {
      type: "array",
      items: { type: "string", enum: ["ios", "android"] },
      "x-flag": "--platform",
    },
  },
};

test("a page's route comes from its path", () => {
  assert.equal(routeOf("index"), "/");
  assert.equal(routeOf("cli/index"), "/cli");
  assert.equal(routeOf("cli/build"), "/cli/build");
});

test("front matter becomes the page's fields", () => {
  const page = parsePage(
    "cli/build",
    "---\ntitle: Build: the command\ndescription: Renders.\ngenerated: flags modules list, config\n---\n\nBody.\n",
  );
  assert.deepEqual(page, {
    id: "cli/build",
    route: "/cli/build",
    title: "Build: the command",
    description: "Renders.",
    generated: [
      { kind: "flags", argument: "modules list" },
      { kind: "config", argument: "" },
    ],
    body: "Body.",
  });
});

test("front matter that the site cannot use is an error", () => {
  const parse = (frontMatter) => () =>
    parsePage("a", `---\n${frontMatter}\n---\nBody.\n`);
  assert.throws(() => parsePage("a", "Body."), /has no front matter/u);
  assert.throws(parse("title: A"), /needs "description"/u);
  assert.throws(
    parse("title: A\ndescription: B\ndraft: true"),
    /unknown front matter key "draft"/u,
  );
  assert.throws(
    parse("title: A\ndescription: B\ngenerated: tables"),
    /unknown generated section "tables"/u,
  );
});

test("a heading's anchor is its text in kebab-case, and unique", () => {
  const slug = slugger();
  assert.equal(slug("Info.plist keys"), "info-plist-keys");
  assert.equal(slug("<code>onChanged</code>"), "onchanged");
  assert.equal(slug("onChanged"), "onchanged-2");
});

test("a command's inputs list arguments first, then flags", () => {
  assert.deepEqual(
    commandInputs(CREATE).map(
      ({ name, positional, required, type, choices }) => ({
        name,
        positional,
        required,
        type,
        choices,
      }),
    ),
    [
      {
        name: "<dir>",
        positional: true,
        required: true,
        type: "string",
        choices: [],
      },
      {
        name: "--yes",
        positional: false,
        required: false,
        type: "boolean",
        choices: [],
      },
      {
        name: "--platform",
        positional: false,
        required: false,
        type: "string, repeatable",
        choices: ["ios", "android"],
      },
    ],
  );
  assert.equal(usageOf("create", CREATE), "crosstive create <dir> [flags]");
});

test("a release is tagged by its one version", () => {
  assert.equal(releaseTag("1.2.0"), "v1.2.0");
});
