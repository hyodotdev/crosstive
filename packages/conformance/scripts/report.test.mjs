import assert from "node:assert/strict";
import { test } from "node:test";

import { buildReport } from "./report.mjs";

const LOG = `
12-07 10:00:00.000 I ReactNativeJS: CrosstiveExample START platform=android build=release
CrosstiveExample PASS rust add: 3
CrosstiveExample PASS conformance / Kv / get returns null for a missing key
CrosstiveExample FAIL conformance / Kv / set stores a value: step 2 (get) returned null, want "one"
CrosstiveExample BLOCKED conformance / Device / authenticate returns true when the biometric matches: the host does not provide biometric-match
CrosstiveExample DONE passed=2/4 blocked=1
`;

test("a module with a two-word name reads its own package", () => {
  const report = buildReport(
    "CrosstiveExample PASS conformance / MediaLibrary / photos past the end are empty\n",
    { platform: "ios", device: "iPhone" },
  );
  assert.match(report.modules.MediaLibrary.version, /^\d+\.\d+\.\d+/);
});

test("a module named differently from its directory reads its own package", () => {
  const report = buildReport(
    "CrosstiveExample PASS conformance / Images / prefetch loads a picture\n",
    { platform: "ios", device: "iPhone" },
  );
  assert.match(report.modules.Images.version, /^\d+\.\d+\.\d+/);
});

test("collects the conformance lines by module with the versions", () => {
  const report = buildReport(LOG, { platform: "android", device: "Pixel 2" });
  assert.deepEqual(report.summary, { pass: 1, fail: 1, blocked: 1 });
  assert.equal(report.platform, "android");
  assert.equal(report.device, "Pixel 2");
  for (const field of ["suiteVersion", "runtimeVersion", "specVersion"]) {
    assert.match(report[field], /^\d+\.\d+\.\d+/, field);
  }
  assert.match(report.modules.Kv.version, /^\d+\.\d+\.\d+/);
  assert.deepEqual(report.modules.Kv.results, [
    { case: "get returns null for a missing key", status: "pass", detail: "" },
    {
      case: "set stores a value",
      status: "fail",
      detail: 'step 2 (get) returned null, want "one"',
    },
  ]);
  assert.deepEqual(report.modules.Device.results[0], {
    case: "authenticate returns true when the biometric matches",
    status: "blocked",
    detail: "the host does not provide biometric-match",
  });
});

test("a log without conformance lines gives an empty report", () => {
  const report = buildReport("CrosstiveExample PASS rust add: 3\n", {
    platform: "ios",
    device: "simulator",
  });
  assert.deepEqual(report.summary, { pass: 0, fail: 0, blocked: 0 });
  assert.deepEqual(report.modules, {});
});
