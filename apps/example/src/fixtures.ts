import { CrosstiveError, type Json } from "crosstive";
import {
  Echo,
  EchoError,
  type Profile,
  type Tick,
} from "@crosstive/fixture-echo";
import { Host, HostError } from "@crosstive/fixture-host";
import { InAppUpdates } from "@crosstive/in-app-updates";

import config from "../crosstive.json";
import { Checks, type Result, sleep } from "./harness";
import { platform } from "./platform";

/** The members the Rust fixture and the Swift and Kotlin fixture share. */
type Fixture = Omit<typeof Echo, "dataDir">;

const UNICODE = "crosstive 한글 🚀";

const PROFILE: Profile = {
  name: UNICODE,
  age: 255,
  score: -0.5,
  id: 2n ** 64n - 1n,
  tags: ["a", "", UNICODE],
  avatar: new Uint8Array([0, 1, 254, 255]).buffer,
  attributes: { plain: "value", 키: "값" },
  shape: { type: "rect", width: 3, height: 4.5 },
  favorite: "green",
  path: [
    { x: 0, y: 0 },
    { x: 1.5, y: -2 },
  ],
};

const EMPTY_PROFILE: Profile = {
  name: "",
  age: 0,
  score: 0,
  id: 0n,
  tags: [],
  avatar: null,
  attributes: {},
  shape: { type: "empty" },
  favorite: null,
  path: [],
};

const JSON_VALUE: Json = {
  null: null,
  yes: true,
  no: false,
  zero: 0,
  negativeZero: -0,
  fraction: -0.1,
  beyondSafeIntegers: 2 ** 53 + 2,
  largest: Number.MAX_VALUE,
  smallest: Number.MIN_VALUE,
  text: UNICODE,
  empty: "",
  list: [1, "two", null, false, [], {}, [[-0]]],
  nested: { a: { b: { c: [{ d: null }] } } },
  "키 🚀": "값",
  "": "an empty key",
  "0": "a key that looks like an index",
  "a.b c": 1,
};

/** `depth` arrays, one inside the other, around a null. */
function nest(depth: number): Json {
  let value: Json = null;
  for (let i = 0; i < depth; i++) {
    value = [value];
  }
  return value;
}

function depthOf(value: Json): number {
  let depth = 0;
  for (let at = value; Array.isArray(at); at = at[0]) {
    depth++;
  }
  return depth;
}

function bytes(...values: number[]): ArrayBuffer {
  return new Uint8Array(values).buffer;
}

/** Subscribes, waits for `count` events, and removes the listener. */
function ticks<T = number>(
  module: Fixture,
  count: number,
  pick: (event: Tick) => T = (event) => event.count as T,
): Promise<T[]> {
  return new Promise((resolve) => {
    const seen: T[] = [];
    const subscription = module.onTick((event) => {
      seen.push(pick(event));
      if (seen.length === count) {
        subscription.remove();
        // An event after `remove` would show up as one more entry.
        setTimeout(() => resolve(seen), 150);
      }
    });
  });
}

/**
 * Rust on the web runs on the page's one thread, so a Rust member there can
 * neither wait nor start a thread: Echo's `delayedAdd` waits and its `tick`
 * starts one.
 */
const RUST_THREADS = platform !== "web";

async function shared(
  t: Checks,
  module: Fixture,
  moduleName: string,
  ErrorClass: typeof CrosstiveError,
  threads = true,
): Promise<void> {
  const errorName = `${moduleName}Error`;

  t.equal("ping", module.ping(), undefined);
  t.equal("add", module.add(1.5, 2.25), 3.75);
  t.equal(
    "bool",
    [module.echoBool(true), module.echoBool(false)],
    [true, false],
  );
  t.equal("i8", [module.echoI8(-128), module.echoI8(127)], [-128, 127]);
  t.equal(
    "i16",
    [module.echoI16(-32768), module.echoI16(32767)],
    [-32768, 32767],
  );
  t.equal(
    "i32",
    [module.echoI32(-2147483648), module.echoI32(2147483647)],
    [-2147483648, 2147483647],
  );
  t.equal(
    "i64",
    [module.echoI64(-(2n ** 63n)), module.echoI64(2n ** 63n - 1n)],
    [-(2n ** 63n), 2n ** 63n - 1n],
  );
  t.equal("u8", [module.echoU8(0), module.echoU8(255)], [0, 255]);
  t.equal("u16", module.echoU16(65535), 65535);
  t.equal("u32", module.echoU32(4294967295), 4294967295);
  t.equal("u64", module.echoU64(2n ** 64n - 1n), 2n ** 64n - 1n);
  t.equal(
    "f32",
    [module.echoF32(1.5), module.echoF32(0.1)],
    [1.5, Math.fround(0.1)],
  );
  t.equal(
    "string",
    [UNICODE, "", "a\0b", "x".repeat(10000)].map((text) =>
      module.echoString(text),
    ),
    [UNICODE, "", "a\0b", "x".repeat(10000)],
  );
  t.equal(
    "bytes",
    module.xorBytes(bytes(0, 1, 2, 255), 0xff),
    bytes(255, 254, 253, 0),
  );
  t.equal("bytes empty", module.xorBytes(bytes(), 1), bytes());
  t.equal(
    "bytes typed array",
    module.xorBytes(new Uint8Array([9, 1, 2, 9]).subarray(1, 3), 0),
    bytes(1, 2),
  );
  t.equal(
    "bytes DataView",
    module.xorBytes(new DataView(bytes(9, 1, 2, 9), 1, 2), 0),
    bytes(1, 2),
  );
  t.equal(
    "bytes string",
    module.xorBytes(UNICODE, 0),
    new TextEncoder().encode(UNICODE).buffer,
  );
  t.equal(
    "option",
    [
      module.echoOption(null),
      module.echoOption(),
      module.echoOption(""),
      module.echoOption(UNICODE),
    ],
    [null, null, "", UNICODE],
  );
  t.equal(
    "list",
    [module.echoList([]), module.echoList([1, -2, 3])],
    [[], [1, -2, 3]],
  );
  t.equal(
    "map",
    [module.echoMap({}), module.echoMap({ a: 1.5, 키: -2 })],
    [{}, { a: 1.5, 키: -2 }],
  );
  t.equal("record", module.echoProfile(PROFILE), PROFILE);
  t.equal("record empty", module.echoProfile(EMPTY_PROFILE), EMPTY_PROFILE);
  t.equal(
    "enum with data",
    [
      module.echoShape({ type: "circle", radius: 2 }),
      module.echoShape({ type: "rect", width: 1, height: 2 }),
      module.echoShape({ type: "empty" }),
    ],
    [
      { type: "circle", radius: 2 },
      { type: "rect", width: 1, height: 2 },
      { type: "empty" },
    ],
  );
  t.equal(
    "enum",
    (["red", "green", "blue"] as const).map((color) => module.echoColor(color)),
    ["red", "green", "blue"],
  );

  json(t, module);

  t.equal("no error", module.fail(0), 0);
  t.throws("error", () => module.fail(1), {
    name: errorName,
    module: moduleName,
    code: "not-ready",
    message: "The module is not ready.",
  });
  t.throws("error with fields", () => module.fail(2), {
    name: errorName,
    module: moduleName,
    code: "rejected",
    reason: "the fixture rejects code 2",
    requested: 2,
  });
  try {
    module.fail(1);
  } catch (error) {
    t.equal(
      "error class",
      [
        error instanceof ErrorClass,
        error instanceof CrosstiveError,
        error instanceof Error,
      ],
      [true, true, true],
    );
  }

  t.throws("wrong type", () => module.add("1" as never, 2), {
    name: "TypeError",
  });
  t.throws("out of range", () => module.echoU8(256), { name: "TypeError" });
  t.throws("fraction for an integer", () => module.echoI32(1.5), {
    name: "TypeError",
  });
  t.throws("number for a bigint", () => module.echoI64(1 as never), {
    name: "TypeError",
  });
  t.throws("number for bytes", () => module.xorBytes(1 as never, 0), {
    name: "TypeError",
  });
  t.throws("unknown variant", () => module.echoColor("purple" as never), {
    name: "TypeError",
  });
  t.throws("missing field", () => module.echoProfile({ name: "x" } as never), {
    name: "TypeError",
  });
  t.throws("missing argument", () => (module.add as (a: number) => number)(1), {
    name: "TypeError",
  });

  t.equal("async record", await module.delayedProfile(PROFILE), PROFILE);
  t.equal("async no error", await module.failLater(0), 0);
  await t.rejects("async error", module.failLater(1), {
    name: errorName,
    code: "not-ready",
  });
  await t.rejects("async error with fields", module.failLater(2), {
    name: errorName,
    code: "rejected",
    reason: "the fixture rejects code 2",
    requested: 2,
  });
  t.throws("event listener type", () => module.onTick("no" as never), {
    name: "TypeError",
  });
  if (!threads) {
    t.equal("async without waiting", await module.delayedAdd(2, 3, 0), 5);
    return;
  }

  let settled = false;
  const started = Date.now();
  const pending = module.delayedAdd(2, 3, 40).then((sum) => {
    settled = true;
    return sum;
  });
  t.equal("async is pending after the call", settled, false);
  t.equal("async", await pending, 5);
  t.equal("async waited", Date.now() - started >= 35, true);
  t.equal(
    "async in parallel",
    await Promise.all([1, 2, 3, 4].map((n) => module.delayedAdd(n, n, 10))),
    [2, 4, 6, 8],
  );

  t.equal("event", await ticks(module, 3), [1, 2, 3]);
  t.equal("event restarts for a new listener", await ticks(module, 2), [1, 2]);
  t.equal("event json", await ticks(module, 2, (event) => event.detail), [
    { count: 1, odd: true },
    { count: 2, odd: false },
  ]);
  const [first, second] = await Promise.all([
    ticks(module, 2),
    ticks(module, 2),
  ]);
  t.equal(
    "event reaches every listener",
    [first.length, second.length],
    [2, 2],
  );
  const subscription = module.onTick(() => {});
  subscription.remove();
  t.equal("event remove twice", subscription.remove(), undefined);
}

/** `crosstive::Json`: what crosses, what is dropped, and what is refused. */
function json(t: Checks, module: Fixture): void {
  t.equal("json", module.echoJson(JSON_VALUE), JSON_VALUE);
  const primitives: Json[] = [null, true, false, 0, -0, 1.5, "", UNICODE];
  t.equal(
    "json primitives",
    primitives.map((value) => module.echoJson(value)),
    primitives,
  );
  t.equal(
    "json empty array and object",
    [module.echoJson([]), module.echoJson({})],
    [[], {}],
  );
  const odd = JSON.parse(
    '{"__proto__": {"a": 1}, "constructor": 2, "toString": 3}',
  ) as Json;
  const echoed = module.echoJson(odd);
  t.equal("json keys of Object.prototype", echoed, odd);
  t.equal(
    "json __proto__ is a key",
    [
      Object.getPrototypeOf(echoed) === Object.prototype,
      Object.keys(echoed as object).sort(),
    ],
    [true, ["__proto__", "constructor", "toString"]],
  );
  t.equal(
    "json undefined",
    // @ts-expect-error `undefined` in an array is not a JSON value; the runtime makes it `null`.
    // eslint-disable-next-line no-sparse-arrays
    module.echoJson({ keep: 1, drop: undefined, list: [1, undefined, , 2] }),
    { keep: 1, list: [1, null, null, 2] },
  );
  t.equal("json nested 128 deep", depthOf(module.echoJson(nest(128))), 128);
  t.throws("json nested too deep", () => module.echoJson(nest(129)), {
    name: "TypeError",
    message:
      "Expected a JSON value nested at most 128 levels deep for `value`.",
  });
  const cycle: Json[] = [];
  cycle.push({ cycle });
  t.throws("json cycle", () => module.echoJson(cycle), { name: "TypeError" });
  const refused: [string, unknown][] = [
    ["NaN", NaN],
    ["infinity", [1, { a: -Infinity }]],
    ["undefined", undefined],
    ["function", { run: () => 1 }],
    ["symbol", [Symbol("no")]],
    ["bigint", { id: 1n }],
    ["ArrayBuffer", bytes(1)],
  ];
  for (const [name, value] of refused) {
    t.throws(`json ${name}`, () => module.echoJson(value as never), {
      name: "TypeError",
    });
  }

  t.equal(
    "json option",
    [
      module.echoOptionalJson(null),
      module.echoOptionalJson(undefined as never),
      module.echoOptionalJson(0),
      module.echoOptionalJson(false),
      module.echoOptionalJson(JSON_VALUE),
    ],
    [null, null, 0, false, JSON_VALUE],
  );
  const document = {
    body: JSON_VALUE,
    note: { a: [1] },
    items: [null, 1, "a", [], {}],
    named: { none: null, list: [true], 키: { 값: -0 } },
  };
  t.equal("json in a record", module.echoDocument(document), document);
  const bare = { body: null, note: null, items: [], named: {} };
  t.equal("json in a record, empty", module.echoDocument(bare), bare);
  t.throws(
    "json missing field",
    () => module.echoDocument({ note: null, items: [], named: {} } as never),
    { name: "TypeError", message: "Expected a JSON value for `body`." },
  );
  t.equal("json from the implementation", module.sampleJson(), {
    nan: null,
    list: [1, "two", null],
  });
}

/** Runs every fixture member on the current platform. */
export async function runFixtures(): Promise<Result[]> {
  const echo = new Checks("Echo");
  await shared(echo, Echo, "Echo", EchoError, RUST_THREADS);
  echo.equal("data directory", Echo.dataDir().endsWith("/crosstive"), true);

  const host = new Checks("Host");
  await shared(host, Host, "Host", HostError);
  host.equal("other codes return", Host.fail(3), 3);
  host.equal("camera", typeof Host.hasCamera(), "boolean");
  // Started without waiting: each call reaches the module before the next.
  const noted = Array.from({ length: 200 }, (_, index) => index);
  await Promise.all(noted.map((value) => Host.note(value)));
  host.equal("async members start in call order", Host.takeNotes(), noted);
  const unavailable = {
    name: "CrosstiveError",
    module: "Host",
    code: "unavailable",
  };
  if (platform === "ios") {
    host.equal("iOS member", Host.bundleIdIOS(), config.ios.bundleIdentifier);
  } else {
    host.equal(`iOS member on ${platform}`, Host.bundleIdIOS(), null);
  }
  host.equal(
    "starts with the app",
    Host.startedAtLaunch(),
    platform === "web" ? null : true,
  );
  host.equal(
    "build ID",
    /^[0-9a-f]{32}$/.test(Host.buildIdAndroid() ?? ""),
    platform === "android",
  );
  if (platform === "android") {
    host.equal("Android member", (Host.sdkIntAndroid() ?? 0) >= 24, true);
    host.equal(
      "async Android member",
      (await Host.sdkIntLaterAndroid()) >= 24,
      true,
    );
    host.throws("unexpected exception", () => Host.crashAndroid(), {
      name: "CrosstiveError",
      module: "Host",
      code: "internal",
    });
    host.equal("works after an exception", Host.add(1, 1), 2);
  } else {
    host.equal(`Android member on ${platform}`, Host.sdkIntAndroid(), null);
    await host.rejects(
      `async Android member on ${platform}`,
      Host.sdkIntLaterAndroid(),
      unavailable,
    );
  }
  // Only Android emits it; a listener is welcome everywhere.
  const silent = InAppUpdates.onProgressed(() => {});
  silent.remove();
  host.equal("event some platforms lack", typeof silent.remove, "function");
  // Lets a late event or completion arrive before the run is reported.
  await sleep(100);
  return [...echo.results, ...host.results];
}

/**
 * Makes Echo panic. Runs after every other check, since on the web a panic
 * stops the WebAssembly module, and only that module.
 */
export async function runPanicFixtures(): Promise<Result[]> {
  const echo = new Checks("Echo");
  echo.throws("panic", () => Echo.fail(3), {
    name: "CrosstiveError",
    module: "Echo",
    code: "internal",
  });
  if (platform === "web") {
    echo.throws("stops after a panic", () => Echo.add(1, 1), {
      name: "CrosstiveError",
      module: "Echo",
      code: "internal",
    });
  } else {
    echo.equal("works after a panic", Echo.add(1, 1), 2);
  }
  await echo.rejects("async panic", Echo.failLater(3), {
    name: "CrosstiveError",
    code: "internal",
  });

  return echo.results;
}
