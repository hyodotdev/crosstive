import { AccessibilityInfo, Platform } from "react-native";

import { Crypto } from "@crosstive/crypto";
import { Echo, type Profile } from "@crosstive/fixture-echo";
import { Host } from "@crosstive/fixture-host";
import { Kv } from "@crosstive/kv";

// Hermes provides performance.now(); React Native's types do not declare it.
declare const performance: { now(): number };

/** Median time of one call. */
export interface Measurement {
  name: string;
  nsPerCall: number;
}

const ROUNDS = 5;

/** How many async calls the "at once" rows start before awaiting any. */
const BATCH = 100;

/**
 * Median over ROUNDS of the mean time per call, after one warm-up round.
 * `perRun` is how many calls one `run` makes.
 */
async function measure(
  name: string,
  calls: number,
  run: () => unknown,
  perRun = 1,
): Promise<Measurement> {
  const rounds: number[] = [];
  for (let round = 0; round <= ROUNDS; round++) {
    const start = performance.now();
    for (let i = 0; i < calls; i++) {
      // A promise is awaited; anything else passes through at no cost worth measuring.
      const result = run();
      if (result instanceof Promise) {
        await result;
      }
    }
    if (round > 0) {
      rounds.push(((performance.now() - start) * 1e6) / (calls * perRun));
    }
    // Lets the screen update between rounds.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  rounds.sort((a, b) => a - b);
  return { name, nsPerCall: Math.round(rounds[Math.floor(rounds.length / 2)]) };
}

const PROFILE: Profile = {
  name: "crosstive",
  age: 30,
  score: 0.5,
  id: 12345678901234567890n,
  tags: ["a", "b", "c"],
  avatar: new Uint8Array(64).buffer,
  attributes: { plan: "pro", locale: "ko-KR" },
  shape: { type: "rect", width: 3, height: 4 },
  favorite: "green",
  path: [
    { x: 0, y: 0 },
    { x: 1, y: 1 },
  ],
};

/**
 * Times the same calls on the Rust module and on the Swift or Kotlin module.
 * The record, list, and map rows measure the wire format between C++ and the
 * implementation.
 */
export async function runBench(
  report: (measurement: Measurement) => void,
): Promise<void> {
  const ascii16 = "crosstive-bench!";
  const unicode16 = "크로스티브 벤치마크 🚀🚀🚀";
  const ascii1k = "x".repeat(1024);
  const bytes64 = new Uint8Array(64).fill(7).buffer;
  const bytes64k = new Uint8Array(64 * 1024).fill(7).buffer;
  const list100 = Array.from({ length: 100 }, (_, index) => index);
  const jsAdd = (a: number, b: number) => a + b;

  report(await measure("js call (baseline)", 200_000, () => jsAdd(1, 2)));
  report(
    await measure("js promise (baseline)", 2_000, () => Promise.resolve(3)),
  );
  // React Native's own module, to show what a hop to a native thread and back
  // costs on this device before crosstive adds anything.
  report(
    await measure("react native async module (baseline)", 2_000, () =>
      AccessibilityInfo.isScreenReaderEnabled(),
    ),
  );
  const modules = [
    ["rust", Echo],
    [
      Platform.select({
        ios: "swift",
        android: "kotlin",
        default: "typescript",
      }),
      Host,
    ],
  ] as const;
  for (const [path, module] of modules) {
    const cases: Array<[string, number, () => unknown]> = [
      ["ping", 200_000, () => module.ping()],
      ["add", 200_000, () => module.add(1, 2)],
      ["string ascii16", 50_000, () => module.echoString(ascii16)],
      ["string unicode16", 50_000, () => module.echoString(unicode16)],
      ["string ascii1k", 20_000, () => module.echoString(ascii1k)],
      ["bytes 64B", 50_000, () => module.xorBytes(bytes64, 1)],
      ["bytes 64KB", 2_000, () => module.xorBytes(bytes64k, 1)],
      ["option", 50_000, () => module.echoOption(ascii16)],
      ["enum", 50_000, () => module.echoColor("green")],
      ["list of 100 i32", 20_000, () => module.echoList(list100)],
      ["record", 20_000, () => module.echoProfile(PROFILE)],
      ["async", 2_000, () => module.delayedAdd(1, 2, 0)],
    ];
    for (const [name, calls, run] of cases) {
      report(await measure(`${name} / ${path}`, calls, run));
    }
    // One call at a time pays for waking two sleeping threads per call. Calls
    // started together keep the threads awake and show the work itself.
    const batch = () =>
      Promise.all(
        Array.from({ length: BATCH }, () => module.delayedAdd(1, 2, 0)),
      );
    report(
      await measure(`async, ${BATCH} at once / ${path}`, 50, batch, BATCH),
    );
  }

  // The official modules, as an app calls them.
  const kilobyte = new Uint8Array(1024).fill(7).buffer;
  report(
    await measure("Kv.set, 16-byte value", 20_000, () =>
      Kv.set("bench", ascii16),
    ),
  );
  report(await measure("Kv.get, 16-byte value", 50_000, () => Kv.get("bench")));
  Kv.clear();
  report(
    await measure("Crypto.digest sha256, 1 KB", 20_000, () =>
      Crypto.digest("sha256", kilobyte),
    ),
  );
  report(
    await measure("Crypto.randomBytes(32)", 20_000, () =>
      Crypto.randomBytes(32),
    ),
  );
}
