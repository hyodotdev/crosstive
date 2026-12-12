#!/usr/bin/env node

// Placeholder for a root script whose tool lands in a later stage. It fails so
// a check that does not exist yet can never be read as a passing check.
const [script = "this script", stage = "a later stage"] = process.argv.slice(2);

console.error(`"${script}" is not implemented until Stage ${stage}.`);
process.exitCode = 1;
