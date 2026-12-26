import { execFileSync } from "node:child_process";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Source and output paths for the generated agent context.
 *
 * The compiler, the pre-commit hook, and the tests all read this list.
 */
export const CONTEXT_DIRECT_INPUTS = Object.freeze({
  compilerRoot: "scripts/agent",
  rootPackage: "package.json",
  versions: "crosstive-versions.json",
});

/** Knowledge sections in compile order; `internal/` has the highest priority. */
export const CONTEXT_KNOWLEDGE_ROOTS = Object.freeze({
  internal: "knowledge/internal",
  external: "knowledge/external",
  decisions: "knowledge/decisions",
});

/** The docs site, whose pages the llms files index and inline. */
export const CONTEXT_DOCS_ROOT = "packages/docs";

/** What a docs page is compiled from, besides its own Markdown. */
export const CONTEXT_DOCS_INPUTS = Object.freeze([
  `${CONTEXT_DOCS_ROOT}/content`,
  `${CONTEXT_DOCS_ROOT}/lib`,
  `${CONTEXT_DOCS_ROOT}/site.json`,
  `${CONTEXT_DOCS_ROOT}/src/generated/cli.json`,
  `${CONTEXT_DOCS_ROOT}/src/generated/ui.json`,
  "packages/ui/examples",
  "modules/*/generated/reference.md",
]);

export const CONTEXT_INPUT_PATHS = Object.freeze([
  ...Object.values(CONTEXT_DIRECT_INPUTS),
  ...Object.values(CONTEXT_KNOWLEDGE_ROOTS),
  ...CONTEXT_DOCS_INPUTS,
]);

export const CONTEXT_OUTPUTS = Object.freeze({
  context: "knowledge/_agent-context/context.md",
  llmsQuick: "packages/docs/public/llms.txt",
  llmsFull: "packages/docs/public/llms-full.txt",
});

export const CONTEXT_OUTPUT_PATHS = Object.freeze(
  Object.values(CONTEXT_OUTPUTS),
);

export const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

const gitLines = (...args: string[]): string[] => {
  const output = execFileSync("git", args, {
    cwd: repositoryRoot,
    encoding: "utf8",
  }).trim();
  return output ? output.split("\n") : [];
};

const stagedContextInputs = (): string[] =>
  gitLines(
    "diff",
    "--cached",
    "--name-only",
    "--diff-filter=ACMRD",
    "--",
    ...CONTEXT_INPUT_PATHS,
  );

/** Tracked files with unstaged edits, plus untracked files, under `paths`. */
const unstagedChanges = (paths: readonly string[]): string[] =>
  [
    ...new Set([
      ...gitLines("diff", "--name-only", "--", ...paths),
      ...gitLines("ls-files", "--others", "--exclude-standard", "--", ...paths),
    ]),
  ].sort();

const printPaths = (entries: readonly string[]): void => {
  for (const entry of entries) {
    console.error(`- ${entry}`);
  }
};

const runCli = (command: string | undefined): void => {
  if (command === "has-staged-inputs") {
    process.exitCode = stagedContextInputs().length > 0 ? 0 : 1;
    return;
  }
  if (command === "assert-inputs-staged-clean") {
    const drift = unstagedChanges(CONTEXT_INPUT_PATHS);
    if (drift.length > 0) {
      console.error(
        "Generated-context inputs contain unstaged or untracked changes. Stage the complete source snapshot:",
      );
      printPaths(drift);
      process.exitCode = 1;
    }
    return;
  }
  if (command === "assert-outputs-clean") {
    const drift = unstagedChanges(CONTEXT_OUTPUT_PATHS);
    if (drift.length > 0) {
      console.error(
        "Compiled agent context differs from the staged snapshot. Stage the regenerated outputs with their sources:",
      );
      printPaths(drift);
      process.exitCode = 1;
    }
    return;
  }
  throw new Error(
    `Unknown context-files command "${command ?? ""}". Expected has-staged-inputs, assert-inputs-staged-clean, or assert-outputs-clean.`,
  );
};

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  runCli(process.argv[2]);
}
