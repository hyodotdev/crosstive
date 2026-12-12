#!/usr/bin/env node

// Keeps Codex, Claude Code, Cursor, and Gemini pointed at the same
// instructions. Surfaces are discovered from disk, so a skill or command added
// for one agent only fails here instead of silently working for that agent.
// The plugin shipped to app developers is held to the same rule: one set of
// skills, two manifests that agree, and briefs the CLI really prints.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(scriptPath), "..");

const COMMANDS_DIR = ".claude/commands";
const CODEX_SKILLS_DIR = ".codex/skills";
const CLAUDE_SKILLS_DIR = ".claude/skills";
const INSTRUCTIONS = "AGENTS.md";
const SKILLS_TABLE = "knowledge/internal/10-agent-tooling.md";

const PLUGIN = "plugins/crosstive";
const PLUGIN_SKILLS_DIR = `${PLUGIN}/skills`;
/** One manifest per host; both describe the same plugin. */
export const pluginManifests = Object.freeze([
  `${PLUGIN}/.claude-plugin/plugin.json`,
  `${PLUGIN}/.codex-plugin/plugin.json`,
]);
/** Where each host looks for the plugins a repository offers. */
export const marketplaces = Object.freeze([
  ".claude-plugin/marketplace.json",
  ".agents/plugins/marketplace.json",
]);
/** The CLI schema, which names the roles `crosstive init` has a brief for. */
const CLI_SCHEMA = "packages/docs/src/generated/cli.json";
/** Fields the two manifests must state identically. */
const SHARED_MANIFEST_FIELDS = Object.freeze([
  "name",
  "version",
  "description",
  "homepage",
  "repository",
  "license",
]);

// Codex and Cursor read AGENTS.md directly; these must resolve to it.
export const instructionSymlinks = Object.freeze(["CLAUDE.md", "GEMINI.md"]);

/** Router files that point a host at the shared instructions. */
export const routerFiles = Object.freeze([
  ".cursor/rules/crosstive-ssot.mdc",
  ".gemini/styleguide.md",
]);

// Long enough for a pointer and host notes; a restated workflow is not.
export const ADAPTER_MAX_LINES = 25;

function read(root, relative) {
  return fs.readFileSync(path.join(root, relative), "utf8");
}

function exists(root, relative) {
  return fs.existsSync(path.join(root, relative));
}

function lineCount(text) {
  return text.trimEnd().split("\n").length;
}

function listSkillNames(root, relative) {
  const directory = path.join(root, relative);
  if (!fs.existsSync(directory)) return [];

  return fs
    .readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

export function listCommands(root = repositoryRoot) {
  const directory = path.join(root, COMMANDS_DIR);
  if (!fs.existsSync(directory)) return [];

  return fs
    .readdirSync(directory)
    .filter((name) => name.endsWith(".md"))
    .map((name) => name.replace(/\.md$/u, ""))
    .sort();
}

export function listSkills(root = repositoryRoot) {
  return {
    codex: listSkillNames(root, CODEX_SKILLS_DIR),
    claude: listSkillNames(root, CLAUDE_SKILLS_DIR),
  };
}

/** A Claude file must point at the canonical body and stay a pointer. */
function findAdapterFindings(root, file, canonical) {
  const findings = [];
  const text = read(root, file);

  if (!text.includes(canonical)) {
    findings.push(`${file} must point at its canonical ${canonical} body`);
  }
  if (lineCount(text) > ADAPTER_MAX_LINES) {
    findings.push(
      `${file} has ${lineCount(text)} lines; an adapter stays within ${ADAPTER_MAX_LINES} and leaves the workflow to ${canonical}`,
    );
  }

  return findings;
}

const readJson = (root, relative) => JSON.parse(read(root, relative));

/** `name` and `description` from a skill's front matter. */
function frontMatter(text) {
  const block = text.match(/^---\n([\s\S]*?)\n---\n/u)?.[1] ?? "";
  return Object.fromEntries(
    block
      .split("\n")
      .map((line) => line.match(/^(\w+):\s*(.+)$/u))
      .filter(Boolean)
      .map(([, key, value]) => [key, value]),
  );
}

/** Where a marketplace entry says its plugin lives. */
const sourcePath = (entry) =>
  typeof entry.source === "string" ? entry.source : entry.source?.path;

/** The plugin for app developers: manifests, skills, marketplaces. */
function findPluginFindings(root) {
  if (!exists(root, PLUGIN)) return [];
  const findings = [];

  const present = pluginManifests.filter((file) => {
    if (exists(root, file)) return true;
    findings.push(`${file} is missing; its host cannot load the plugin`);
    return false;
  });
  const [first, ...rest] = present.map((file) => readJson(root, file));
  for (const [index, manifest] of rest.entries()) {
    for (const field of SHARED_MANIFEST_FIELDS) {
      if (manifest[field] !== first[field]) {
        findings.push(
          `${present[index + 1]} "${field}" differs from ${present[0]}`,
        );
      }
    }
  }

  const skills = listSkillNames(root, PLUGIN_SKILLS_DIR);
  if (skills.length === 0) {
    findings.push(`${PLUGIN_SKILLS_DIR} holds no skill`);
  }
  const roles = exists(root, CLI_SCHEMA)
    ? readJson(root, CLI_SCHEMA).commands.init.properties.role.enum
    : null;
  const table = exists(root, SKILLS_TABLE) ? read(root, SKILLS_TABLE) : "";
  for (const skill of skills) {
    const file = `${PLUGIN_SKILLS_DIR}/${skill}/SKILL.md`;
    if (!exists(root, file)) {
      findings.push(`${file} is missing`);
      continue;
    }
    const text = read(root, file);
    const { name, description } = frontMatter(text);
    if (name !== skill) {
      findings.push(`${file} must set \`name: ${skill}\` in its front matter`);
    }
    if (!description) {
      findings.push(`${file} needs a \`description\` in its front matter`);
    }
    // The plugin leaves the repository, so a path into it leads nowhere.
    if (/\b(knowledge|crates|scripts)\/|AGENTS\.md/u.test(text)) {
      findings.push(
        `${file} points into this repository; link to a published docs page`,
      );
    }
    const asked = [...text.matchAll(/init --role ([a-z-]+)/gu)].map(
      (match) => match[1],
    );
    if (asked.length === 0) {
      findings.push(
        `${file} must start from a \`crosstive init --role\` brief`,
      );
    }
    for (const role of asked) {
      if (roles && !roles.includes(role)) {
        findings.push(
          `${file} asks for the role "${role}"; \`crosstive init\` has ${roles.join(", ")}`,
        );
      }
    }
    if (!table.includes(`\`${skill}\``)) {
      findings.push(`${SKILLS_TABLE} does not list the plugin skill ${skill}`);
    }
  }

  const pluginName = first?.name;
  for (const file of marketplaces) {
    if (!exists(root, file)) {
      findings.push(`${file} is missing; its host cannot find the plugin`);
      continue;
    }
    const entry = readJson(root, file).plugins?.find(
      (plugin) => plugin.name === pluginName,
    );
    if (!entry) {
      findings.push(`${file} does not list the plugin ${pluginName}`);
    } else if (path.normalize(sourcePath(entry) ?? "") !== PLUGIN) {
      findings.push(`${file} must point ${pluginName} at ./${PLUGIN}`);
    }
  }

  return findings;
}

export function auditAgentSurfaces(root = repositoryRoot) {
  const findings = [];
  const commands = listCommands(root);
  const { codex, claude } = listSkills(root);

  for (const name of codex) {
    const canonical = `${CODEX_SKILLS_DIR}/${name}/SKILL.md`;
    const adapter = `${CLAUDE_SKILLS_DIR}/${name}/SKILL.md`;

    if (!exists(root, canonical)) {
      findings.push(`${canonical} is missing`);
    } else if (!exists(root, adapter)) {
      findings.push(
        `${adapter} is missing; Claude cannot use the ${name} skill`,
      );
    } else {
      findings.push(...findAdapterFindings(root, adapter, canonical));
    }
  }

  for (const name of claude) {
    if (!codex.includes(name)) {
      findings.push(
        `${CODEX_SKILLS_DIR}/${name}/SKILL.md is missing; Codex cannot use the ${name} skill`,
      );
    }
  }

  // A slash command reaches only Claude, so each one adapts a canonical skill.
  for (const command of commands) {
    const canonical = `${CODEX_SKILLS_DIR}/${command}/SKILL.md`;
    const file = `${COMMANDS_DIR}/${command}.md`;

    if (!exists(root, canonical)) {
      findings.push(
        `${file} has no canonical ${canonical}; Codex cannot run /${command}`,
      );
    } else {
      findings.push(...findAdapterFindings(root, file, canonical));
    }
  }

  if (!exists(root, SKILLS_TABLE)) {
    findings.push(`${SKILLS_TABLE} is missing; it lists every skill`);
  } else {
    const skillsTable = read(root, SKILLS_TABLE);

    for (const skill of codex) {
      if (!skillsTable.includes(`\`$${skill}\``)) {
        findings.push(`${SKILLS_TABLE} skills table is missing $${skill}`);
      }
    }
    for (const command of commands) {
      if (!skillsTable.includes(`\`/${command}\``)) {
        findings.push(`${SKILLS_TABLE} skills table is missing /${command}`);
      }
    }
  }

  for (const link of instructionSymlinks) {
    const target = path.join(root, link);

    // lstat, not exists: a dangling symlink is still present.
    const stats = fs.lstatSync(target, { throwIfNoEntry: false });
    if (!stats) {
      findings.push(`${link} is missing; it must symlink to ${INSTRUCTIONS}`);
    } else if (
      !stats.isSymbolicLink() ||
      fs.readlinkSync(target) !== INSTRUCTIONS
    ) {
      findings.push(`${link} must be a symlink to ${INSTRUCTIONS}`);
    }
  }

  if (!exists(root, INSTRUCTIONS)) {
    findings.push(`${INSTRUCTIONS} is missing; every agent reads it`);
  }

  for (const file of routerFiles) {
    if (!exists(root, file)) {
      findings.push(
        `${file} is missing; it routes its host to ${INSTRUCTIONS}`,
      );
    } else if (!read(root, file).includes(INSTRUCTIONS)) {
      findings.push(`${file} must route to ${INSTRUCTIONS}`);
    }
  }

  findings.push(...findPluginFindings(root));

  return findings.sort();
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  const errors = auditAgentSurfaces();

  if (errors.length === 0) {
    console.log("Agent surface audit: clean.");
  } else {
    console.error("Agent surface audit failed:");
    for (const error of errors) {
      console.error(`- ${error}`);
    }
    process.exitCode = 1;
  }
}
