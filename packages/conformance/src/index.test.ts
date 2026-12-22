import { expect, test } from "bun:test";

import { type Host, runSuite, type Suite } from "./index";
import { decode, matches } from "./match";
import { suites } from "./suites";

const HOST: Host = { platform: "android", provides: [] };

/** Kv as the spec describes it, in memory. */
function memoryKv() {
  const entries = new Map<string, string>();
  return {
    get: (key: string) => entries.get(key) ?? null,
    set: (key: string, value: string) => void entries.set(key, value),
    remove: (key: string) => entries.delete(key),
    keys: () => [...entries.keys()],
    clear: () => entries.clear(),
    compact: async () => ({ freedBytes: 0n, liveKeys: entries.size }),
  };
}

function statuses(results: { status: string }[]): string[] {
  return results.map((result) => result.status);
}

test("a module that follows the suite passes every case", async () => {
  const results = await runSuite(suites.Kv, memoryKv(), HOST);
  expect(results.filter((result) => result.status !== "pass")).toEqual([]);
  expect(results).toHaveLength(suites.Kv.cases.length);
});

test("a wrong result fails the case and names the step", async () => {
  const kv = { ...memoryKv(), remove: () => true };
  const results = await runSuite(suites.Kv, kv, HOST);
  const failed = results.filter((result) => result.status === "fail");
  expect(failed[0].case).toBe("remove reports whether a value was removed");
  expect(failed[0].detail).toBe("step 4 (remove) returned true, want false");
});

test("errors are matched by code and fields", async () => {
  const suite: Suite = {
    module: "Fake",
    cases: [
      {
        name: "sync",
        steps: [{ call: "fail", throws: { code: "too-large", max: 4 } }],
      },
      {
        name: "async",
        steps: [{ call: "failLater", throws: { code: "too-large" } }],
      },
      {
        name: "wrong field",
        steps: [{ call: "fail", throws: { code: "too-large", max: 5 } }],
      },
      { name: "unexpected", steps: [{ call: "fail", returns: 1 }] },
      {
        name: "missing",
        steps: [{ call: "ok", throws: { code: "too-large" } }],
      },
    ],
  };
  const error = Object.assign(new Error("too large"), {
    code: "too-large",
    max: 4,
  });
  const module = {
    ok: () => 1,
    fail: () => {
      throw error;
    },
    failLater: () => Promise.reject(error),
  };
  const results = await runSuite(suite, module, HOST);
  expect(statuses(results)).toEqual(["pass", "pass", "fail", "fail", "fail"]);
  expect(results[4].detail).toBe(
    "step 1 (ok) returned 1, want error too-large",
  );
});

test("a case for another platform does not run", async () => {
  const results = await runSuite(
    suites.Device,
    {},
    { platform: "ios", provides: [] },
  );
  expect(results.map((result) => result.case)).not.toContain(
    "system names Android and its version",
  );
});

test("a case the host cannot arrange is blocked, not passed", async () => {
  const suite: Suite = {
    module: "Fake",
    cases: [{ name: "needs a finger", needs: ["biometric-match"], steps: [] }],
  };
  expect(await runSuite(suite, {}, HOST)).toEqual([
    {
      module: "Fake",
      case: "needs a finger",
      status: "blocked",
      detail: "the host does not provide biometric-match",
    },
  ]);
  const arranged = await runSuite(
    suite,
    {},
    { ...HOST, provides: ["biometric-match"] },
  );
  expect(statuses(arranged)).toEqual(["pass"]);
});

test("an event step waits for one event and removes the listener", async () => {
  const suite: Suite = {
    module: "Fake",
    cases: [
      {
        name: "emits",
        steps: [{ event: "tick", within: 1000, emits: { count: 1 } }],
      },
      { name: "silent", steps: [{ event: "never", within: 20, emits: null }] },
    ],
  };
  let removed = 0;
  const subscription = { remove: () => void (removed += 1) };
  const module = {
    onTick(listener: (event: unknown) => void) {
      setTimeout(() => listener({ count: 1 }), 5);
      return subscription;
    },
    onNever: () => subscription,
  };
  const results = await runSuite(suite, module, HOST);
  expect(statuses(results)).toEqual(["pass", "fail"]);
  expect(results[1].detail).toContain("no event arrived within 20 ms");
  expect(removed).toBe(2);
});

test("patterns", () => {
  const bytes = new Uint8Array([0xab, 0x01]).buffer;
  expect(matches({ $bytes: "ab01" }, bytes)).toBe(true);
  expect(matches({ $bytes: "ab02" }, bytes)).toBe(false);
  expect(matches({ $bigint: "18446744073709551615" }, 2n ** 64n - 1n)).toBe(
    true,
  );
  expect(matches({ $bigint: "1" }, 1)).toBe(false);
  expect(matches({ $type: "bytes", length: 2 }, bytes)).toBe(true);
  expect(matches({ $type: "bytes", length: 3 }, bytes)).toBe(false);
  expect(matches({ $type: "number" }, "1")).toBe(false);
  expect(matches({ $unordered: ["a", "b"] }, ["b", "a"])).toBe(true);
  expect(matches({ $unordered: ["a", "a"] }, ["a", "b"])).toBe(false);
  expect(matches({ $contains: ["b"] }, ["a", "b"])).toBe(true);
  expect(matches({ $contains: ["b"] }, ["a"])).toBe(false);
  expect(matches({ $contains: { a: 1 } }, { a: 1, b: 2 })).toBe(true);
  expect(matches({ $contains: { a: 1 } }, { b: 2 })).toBe(false);
  expect(matches({ $contains: { a: 1 } }, null)).toBe(false);
  expect(matches({ $contains: "b" }, "abc")).toBe(true);
  expect(matches({ $contains: "b" }, "ac")).toBe(false);
  expect(matches({ $contains: "b" }, ["b"])).toBe(false);
  expect(matches({ $oneOf: [null, { $type: "string" }] }, null)).toBe(true);
  expect(matches({ $oneOf: [null, { $type: "string" }] }, 1)).toBe(false);
  expect(matches({ a: 1 }, { a: 1, b: 2 })).toBe(false);
  expect(matches([1, [2]], [1, [2]])).toBe(true);
  expect(matches(null, undefined)).toBe(false);
});

test("a step reads a result an earlier step saved", async () => {
  const opened = new Map<number, string>();
  const files = {
    open: (path: string) => {
      opened.set(7, path);
      return { id: 7, path };
    },
    read: (id: number) => opened.get(id) ?? null,
  };
  const suite: Suite = {
    module: "Files",
    cases: [
      {
        name: "saved",
        steps: [
          { call: "open", args: ["a.txt"], saves: "file" },
          { call: "read", args: [{ $saved: "file.id" }], returns: "a.txt" },
        ],
      },
      {
        name: "returned again",
        steps: [
          { call: "open", args: ["a.txt"], saves: "file" },
          {
            call: "open",
            args: ["a.txt"],
            returns: { $contains: { id: { $saved: "file.id" } } },
          },
          { call: "read", args: [7], returns: { $saved: "file.id" } },
        ],
      },
      {
        name: "never saved",
        steps: [{ call: "read", args: [{ $saved: "file.id" }] }],
      },
    ],
  };
  const results = await runSuite(suite, files, HOST);
  expect(statuses(results)).toEqual(["pass", "fail", "fail"]);
  expect(results[1].detail).toBe('step 3 (read) returned "a.txt", want 7');
  expect(results[2].detail).toBe(
    "step 1 (read) threw Error: no step saved file (code undefined)",
  );
});

test("an argument can be a view of its bytes", () => {
  const bytes = (view: ArrayBufferView) => [
    ...new Uint8Array(view.buffer, view.byteOffset, view.byteLength),
  ];
  for (const as of ["Uint8Array", "Uint16Array", "Float32Array", "DataView"]) {
    const view = decode({ $bytes: "01020304", as }) as ArrayBufferView;
    expect(Object.prototype.toString.call(view)).toBe(`[object ${as}]`);
    expect(bytes(view)).toEqual([1, 2, 3, 4]);
    expect(view.buffer.byteLength).toBeGreaterThan(view.byteLength);
  }
  expect(() => decode({ $bytes: "01", as: "Array" })).toThrow("no view type");
});

test("a case reads the values the host gives it", async () => {
  const suite: Suite = {
    module: "Fake",
    cases: [
      {
        name: "echoes",
        steps: [{ call: "echo", args: [{ $saved: "a-file" }], returns: "uri" }],
      },
    ],
  };
  const host = { ...HOST, values: { "a-file": "uri" } };
  const module = { echo: (value: string) => value };
  expect(statuses(await runSuite(suite, module, host))).toEqual(["pass"]);
});

test("the host learns which case starts, unless it is blocked", async () => {
  const started: string[] = [];
  const suite: Suite = {
    module: "Fake",
    cases: [
      { name: "runs", steps: [] },
      { name: "is blocked", needs: ["a finger"], steps: [] },
    ],
  };
  const onStart = (module: string, name: string) =>
    void started.push(`${module} / ${name}`);
  await runSuite(suite, {}, { ...HOST, onStart });
  expect(started).toEqual(["Fake / runs"]);
});
