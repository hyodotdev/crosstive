import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  ADAPTER_MAX_LINES,
  auditAgentSurfaces,
  instructionSymlinks,
  listCommands,
  listSkills,
  marketplaces,
  pluginManifests,
  routerFiles,
} from "./audit-agent-surfaces.mjs";

const SKILLS_TABLE = "knowledge/internal/10-agent-tooling.md";

function write(root, relative, text) {
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, text);
}

/** A consistent repository: one skill, one command, every router in place. */
function withRepository(mutate, run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-agents-"));

  try {
    write(root, "AGENTS.md", "# Agent Guidelines\n");
    for (const link of instructionSymlinks) {
      fs.symlinkSync("AGENTS.md", path.join(root, link));
    }
    for (const file of routerFiles) {
      write(root, file, "Read `AGENTS.md`.\n");
    }
    write(root, ".codex/skills/verify-all/SKILL.md", "# Verify All\n");
    write(
      root,
      ".claude/skills/verify-all/SKILL.md",
      "Follow `.codex/skills/verify-all/SKILL.md`.\n",
    );
    write(
      root,
      ".claude/commands/verify-all.md",
      "Follow `.codex/skills/verify-all/SKILL.md`.\n",
    );
    write(root, SKILLS_TABLE, "| `$verify-all` | `/verify-all` |\n");

    mutate(root);
    run(auditAgentSurfaces(root), root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("accepts surfaces that agree", () => {
  withRepository(
    () => {},
    (findings, root) => {
      assert.deepEqual(findings, []);
      assert.deepEqual(listCommands(root), ["verify-all"]);
      assert.deepEqual(listSkills(root), {
        codex: ["verify-all"],
        claude: ["verify-all"],
      });
    },
  );
});

test("rejects a Codex skill with no Claude adapter", () => {
  withRepository(
    (root) => write(root, ".codex/skills/new-module/SKILL.md", "# New\n"),
    (findings) => {
      assert.deepEqual(findings, [
        ".claude/skills/new-module/SKILL.md is missing; Claude cannot use the new-module skill",
        `${SKILLS_TABLE} skills table is missing $new-module`,
      ]);
    },
  );
});

test("rejects a Claude skill with no canonical body", () => {
  withRepository(
    (root) => write(root, ".claude/skills/orphan/SKILL.md", "# Orphan\n"),
    (findings) => {
      assert.deepEqual(findings, [
        ".codex/skills/orphan/SKILL.md is missing; Codex cannot use the orphan skill",
      ]);
    },
  );
});

test("rejects a Codex skill directory with no SKILL.md", () => {
  withRepository(
    (root) => fs.mkdirSync(path.join(root, ".codex/skills/empty")),
    (findings) => {
      assert.deepEqual(findings, [
        ".codex/skills/empty/SKILL.md is missing",
        `${SKILLS_TABLE} skills table is missing $empty`,
      ]);
    },
  );
});

test("rejects an adapter that does not point at the canonical body", () => {
  withRepository(
    (root) =>
      write(root, ".claude/skills/verify-all/SKILL.md", "Run the checks.\n"),
    (findings) => {
      assert.deepEqual(findings, [
        ".claude/skills/verify-all/SKILL.md must point at its canonical .codex/skills/verify-all/SKILL.md body",
      ]);
    },
  );
});

test("rejects an adapter that restates the workflow", () => {
  withRepository(
    (root) =>
      write(
        root,
        ".claude/skills/verify-all/SKILL.md",
        `Follow \`.codex/skills/verify-all/SKILL.md\`.\n${"step\n".repeat(ADAPTER_MAX_LINES)}`,
      ),
    (findings) => {
      assert.deepEqual(findings, [
        `.claude/skills/verify-all/SKILL.md has ${ADAPTER_MAX_LINES + 1} lines; an adapter stays within ${ADAPTER_MAX_LINES} and leaves the workflow to .codex/skills/verify-all/SKILL.md`,
      ]);
    },
  );
});

test("rejects a command with no canonical skill", () => {
  withRepository(
    (root) => write(root, ".claude/commands/release.md", "Release.\n"),
    (findings) => {
      assert.deepEqual(findings, [
        ".claude/commands/release.md has no canonical .codex/skills/release/SKILL.md; Codex cannot run /release",
        `${SKILLS_TABLE} skills table is missing /release`,
      ]);
    },
  );
});

test("rejects a skill the skills table omits", () => {
  withRepository(
    (root) => write(root, SKILLS_TABLE, "No table.\n"),
    (findings) => {
      assert.deepEqual(findings, [
        `${SKILLS_TABLE} skills table is missing $verify-all`,
        `${SKILLS_TABLE} skills table is missing /verify-all`,
      ]);
    },
  );
});

test("rejects a missing skills table", () => {
  withRepository(
    (root) => fs.rmSync(path.join(root, SKILLS_TABLE)),
    (findings) => {
      assert.deepEqual(findings, [
        `${SKILLS_TABLE} is missing; it lists every skill`,
      ]);
    },
  );
});

test("rejects an instruction file that is a copy, not a symlink", () => {
  withRepository(
    (root) => {
      fs.rmSync(path.join(root, "CLAUDE.md"));
      fs.writeFileSync(path.join(root, "CLAUDE.md"), "# Copy\n");
      fs.rmSync(path.join(root, "GEMINI.md"));
    },
    (findings) => {
      assert.deepEqual(findings, [
        "CLAUDE.md must be a symlink to AGENTS.md",
        "GEMINI.md is missing; it must symlink to AGENTS.md",
      ]);
    },
  );
});

test("rejects a symlink left dangling by a missing AGENTS.md", () => {
  withRepository(
    (root) => fs.rmSync(path.join(root, "AGENTS.md")),
    (findings) => {
      assert.deepEqual(findings, [
        "AGENTS.md is missing; every agent reads it",
      ]);
    },
  );
});

test("rejects a router that is missing or routes nowhere", () => {
  withRepository(
    (root) => {
      fs.rmSync(path.join(root, routerFiles[0]));
      write(root, routerFiles[1], "Review carefully.\n");
    },
    (findings) => {
      assert.deepEqual(findings, [
        `${routerFiles[0]} is missing; it routes its host to AGENTS.md`,
        `${routerFiles[1]} must route to AGENTS.md`,
      ]);
    },
  );
});

const PLUGIN_SKILL = "plugins/crosstive/skills/use-modules/SKILL.md";
const MANIFEST = {
  name: "crosstive",
  version: "0.0.0",
  description: "A plugin.",
};

/** The consistent repository plus a plugin with one skill, listed everywhere. */
function withPlugin(mutate, run) {
  withRepository((root) => {
    for (const file of pluginManifests) {
      write(root, file, JSON.stringify(MANIFEST));
    }
    write(
      root,
      PLUGIN_SKILL,
      "---\nname: use-modules\ndescription: Use modules.\n---\n\nRun `npx crosstive init --role app`.\n",
    );
    write(
      root,
      marketplaces[0],
      JSON.stringify({
        plugins: [{ name: "crosstive", source: "./plugins/crosstive" }],
      }),
    );
    write(
      root,
      marketplaces[1],
      JSON.stringify({
        plugins: [
          {
            name: "crosstive",
            source: { source: "local", path: "./plugins/crosstive" },
          },
        ],
      }),
    );
    write(
      root,
      "packages/docs/src/generated/cli.json",
      JSON.stringify({
        commands: {
          init: { properties: { role: { enum: ["app", "module-author"] } } },
        },
      }),
    );
    fs.appendFileSync(path.join(root, SKILLS_TABLE), "| `use-modules` |\n");
    mutate(root);
  }, run);
}

test("accepts a plugin both hosts can load", () => {
  withPlugin(
    () => {},
    (findings) => assert.deepEqual(findings, []),
  );
});

test("rejects a plugin one host cannot load", () => {
  withPlugin(
    (root) => fs.rmSync(path.join(root, pluginManifests[1])),
    (findings) =>
      assert.deepEqual(findings, [
        `${pluginManifests[1]} is missing; its host cannot load the plugin`,
      ]),
  );
});

test("rejects plugin manifests that disagree", () => {
  withPlugin(
    (root) =>
      write(
        root,
        pluginManifests[1],
        JSON.stringify({ ...MANIFEST, version: "0.1.0" }),
      ),
    (findings) =>
      assert.deepEqual(findings, [
        `${pluginManifests[1]} "version" differs from ${pluginManifests[0]}`,
      ]),
  );
});

test("rejects a plugin skill whose name is not its directory", () => {
  withPlugin(
    (root) =>
      write(
        root,
        PLUGIN_SKILL,
        "---\nname: other\n---\n\nRun `crosstive init --role app`.\n",
      ),
    (findings) =>
      assert.deepEqual(findings, [
        `${PLUGIN_SKILL} must set \`name: use-modules\` in its front matter`,
        `${PLUGIN_SKILL} needs a \`description\` in its front matter`,
      ]),
  );
});

test("rejects a plugin skill that asks for a brief the CLI lacks", () => {
  withPlugin(
    (root) =>
      write(
        root,
        PLUGIN_SKILL,
        "---\nname: use-modules\ndescription: Use.\n---\n\nRun `crosstive init --role wizard`.\n",
      ),
    (findings) =>
      assert.deepEqual(findings, [
        `${PLUGIN_SKILL} asks for the role "wizard"; \`crosstive init\` has app, module-author`,
      ]),
  );
});

test("rejects a plugin skill with no brief or a path into the repository", () => {
  withPlugin(
    (root) =>
      write(
        root,
        PLUGIN_SKILL,
        "---\nname: use-modules\ndescription: Use.\n---\n\nRead `knowledge/internal/04-modules.md`.\n",
      ),
    (findings) =>
      assert.deepEqual(findings, [
        `${PLUGIN_SKILL} must start from a \`crosstive init --role\` brief`,
        `${PLUGIN_SKILL} points into this repository; link to a published docs page`,
      ]),
  );
});

test("rejects a plugin skill the tooling page does not list", () => {
  withPlugin(
    (root) => write(root, SKILLS_TABLE, "| `$verify-all` | `/verify-all` |\n"),
    (findings) =>
      assert.deepEqual(findings, [
        `${SKILLS_TABLE} does not list the plugin skill use-modules`,
      ]),
  );
});

test("rejects a marketplace that misses or misplaces the plugin", () => {
  withPlugin(
    (root) => {
      write(root, marketplaces[0], JSON.stringify({ plugins: [] }));
      write(
        root,
        marketplaces[1],
        JSON.stringify({
          plugins: [
            { name: "crosstive", source: { source: "local", path: "./x" } },
          ],
        }),
      );
    },
    (findings) =>
      assert.deepEqual(findings, [
        `${marketplaces[1]} must point crosstive at ./plugins/crosstive`,
        `${marketplaces[0]} does not list the plugin crosstive`,
      ]),
  );
});
