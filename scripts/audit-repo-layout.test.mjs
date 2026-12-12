import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  DOCUMENTED_TREES,
  auditRepositoryLayout,
  findDocumentedTreePaths,
} from "./audit-repo-layout.mjs";

function withTemporaryRepository(run) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "crosstive-layout-"));

  try {
    run(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function makeDirectories(root, ...directories) {
  for (const directory of directories) {
    fs.mkdirSync(path.join(root, directory), { recursive: true });
  }
}

const FENCE = "```";

function tree(...rows) {
  return [`${FENCE}text`, "crosstive/", ...rows, FENCE, ""].join("\n");
}

function writeTrees(root, markdown) {
  for (const documentPath of DOCUMENTED_TREES) {
    const target = path.join(root, documentPath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, markdown);
  }
}

test("accepts the canonical owners", () => {
  withTemporaryRepository((root) => {
    makeDirectories(
      root,
      ".claude",
      ".git",
      "apps/example",
      "crates/crosstive-cli",
      "modules/kv",
      "node_modules",
      "packages/docs",
      "plugins/crosstive",
      "specs/module-spec",
      "target",
    );
    fs.writeFileSync(path.join(root, "package.json"), "{}");
    fs.writeFileSync(path.join(root, "Cargo.toml"), "");

    assert.deepEqual(auditRepositoryLayout(root), []);
  });
});

test("rejects a root that restates an existing owner", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, "docs", "cli", "example", "gql", "packages/docs");

    assert.deepEqual(auditRepositoryLayout(root), [
      "remove duplicate root cli/; use crates/crosstive-cli/ instead",
      "remove duplicate root docs/; use packages/docs/ instead",
      "remove duplicate root example/; use apps/example/ instead",
      "remove duplicate root gql/; use specs/module-spec/ instead",
    ]);
  });
});

test("rejects a root named after a container child", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, "conformance", "packages/conformance");

    assert.deepEqual(auditRepositoryLayout(root), [
      "remove duplicate root conformance/; use packages/conformance/ instead",
    ]);
  });
});

test("rejects an unknown root directory and an unknown root file", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, "tools");
    fs.writeFileSync(path.join(root, "notes.txt"), "");

    assert.deepEqual(auditRepositoryLayout(root), [
      "unknown root directory tools/; extend an existing owner, or document a new one in knowledge/internal/02-architecture.md and ROOT_DIRECTORIES",
      "unknown root file notes.txt; move it under its owner or add it to ROOT_FILES",
    ]);
  });
});

test("accepts the two workflows and rejects other pipeline configuration", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, ".github/workflows", ".github/actions");
    fs.writeFileSync(path.join(root, ".github/workflows/docs.yml"), "");
    fs.writeFileSync(path.join(root, ".github/workflows/release.yml"), "");
    fs.writeFileSync(path.join(root, ".github/workflows/ci.yml"), "");
    fs.writeFileSync(path.join(root, "pipeline.yaml"), "workflows: {}\n");

    assert.deepEqual(auditRepositoryLayout(root), [
      "unknown root file pipeline.yaml; move it under its owner or add it to ROOT_FILES",
      "remove .github/workflows/ci.yml; the only workflows are docs.yml and release.yml",
      "remove .github/actions; the only workflows are docs.yml and release.yml",
    ]);
  });
});

test("rejects an undeclared app or specification root", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, "apps/playground", "specs/client");

    assert.deepEqual(auditRepositoryLayout(root), [
      "unknown directory apps/playground/; declare it in CONTAINER_CHILDREN or move it",
      "unknown directory specs/client/; declare it in CONTAINER_CHILDREN or move it",
    ]);
  });
});

test("a fixture without the documented trees is not drift", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, "packages/docs");

    assert.deepEqual(auditRepositoryLayout(root), []);
  });
});

test("the repository itself must carry both documented trees", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, "packages/docs");

    assert.deepEqual(
      auditRepositoryLayout(root, { requireDocumentedTrees: true }),
      DOCUMENTED_TREES.map(
        (one) => `${one} is registered as a documented tree but does not exist`,
      ),
    );
  });
});

test("reports one documented tree going missing", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, "packages/docs", "knowledge");
    fs.writeFileSync(
      path.join(root, "AGENTS.md"),
      tree("├── packages/", "│   └── docs/", "└── knowledge/"),
    );

    assert.deepEqual(auditRepositoryLayout(root), [
      "knowledge/internal/02-architecture.md is registered as a documented tree but does not exist",
    ]);
  });
});

test("accepts trees that match the filesystem", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, ".husky", "packages/docs", "modules", "apps/example");
    writeTrees(
      root,
      tree(
        "├── packages/",
        "│   └── docs/          # Documentation site",
        "├── modules/           # Official modules",
        "│   └── <name>/        # rust/ ios/ android/",
        "├── apps/",
        "│   └── example/       # Example app",
        "├── knowledge/",
        "│   └── internal/",
        "└── AGENTS.md",
      ),
    );

    assert.deepEqual(auditRepositoryLayout(root), []);
  });
});

test("rejects a documented path that does not exist", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, "packages/docs");
    writeTrees(
      root,
      tree(
        "├── packages/",
        "│   ├── docs/",
        "│   └── ios/",
        "└── knowledge/",
        "    └── internal/",
      ),
    );

    assert.deepEqual(
      auditRepositoryLayout(root),
      DOCUMENTED_TREES.map(
        (one) => `${one} documents packages/ios, which does not exist`,
      ),
    );
  });
});

test("rejects a root directory the trees do not draw", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, "packages/docs", "scripts");
    writeTrees(root, tree("├── packages/", "│   └── docs/", "└── knowledge/"));

    assert.deepEqual(
      auditRepositoryLayout(root),
      DOCUMENTED_TREES.map(
        (one) => `${one} does not document root directory scripts/`,
      ),
    );
  });
});

test("rejects a document whose repository tree cannot be read", () => {
  withTemporaryRepository((root) => {
    makeDirectories(root, "packages/docs");
    writeTrees(root, "# No tree here\n");

    assert.deepEqual(
      auditRepositoryLayout(root),
      DOCUMENTED_TREES.map((one) => `${one} has no readable structure diagram`),
    );
  });
});

test("reads nested entries against their parents", () => {
  assert.deepEqual(
    findDocumentedTreePaths(
      tree(
        "├── packages/",
        "│   ├── core/",
        "│   └── docs/",
        "└── scripts/",
        "    └── agent/",
      ),
    ),
    ["packages", "packages/core", "packages/docs", "scripts", "scripts/agent"],
  );
});

test("reads sibling rows, symlink rows, and annotations", () => {
  assert.deepEqual(
    findDocumentedTreePaths(
      tree(
        "├── CLAUDE.md -> AGENTS.md",
        "├── README.md, LICENSE (MIT), CHANGELOG.md",
        "├── .claude/ .codex/   # thin adapters",
        "└── packages/",
      ),
    ),
    [
      "CLAUDE.md",
      "README.md",
      "LICENSE",
      "CHANGELOG.md",
      ".claude",
      ".codex",
      "packages",
    ],
  );
});

test("placeholders and elisions claim no path", () => {
  assert.deepEqual(
    findDocumentedTreePaths(
      tree(
        "├── modules/",
        "│   └── <name>/",
        "│       └── rust/",
        "└── packages/",
        "    └── ...",
      ),
    ),
    ["modules", "packages"],
  );
});

test("ignores a tree rooted somewhere else", () => {
  assert.equal(
    findDocumentedTreePaths(
      [`${FENCE}text`, "modules/<name>/", "├── rust/", "└── src/", FENCE].join(
        "\n",
      ),
    ),
    null,
  );
});

test("ignores a crosstive/ tree that names no container", () => {
  assert.equal(
    findDocumentedTreePaths(tree("├── src/", "└── Cargo.toml")),
    null,
  );
});

test("a tree that climbs out of the repository is unreadable", () => {
  assert.equal(
    findDocumentedTreePaths(tree("├── packages/", "└── ../elsewhere/")),
    null,
  );
});

test("a child drawn under a row of siblings is unreadable", () => {
  assert.equal(
    findDocumentedTreePaths(
      tree("├── packages/ crates/", "│   └── docs/", "└── scripts/"),
    ),
    null,
  );
});
