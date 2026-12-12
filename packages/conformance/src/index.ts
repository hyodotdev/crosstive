import { decode, describe, type Json, matches } from "./match";

export type { Json } from "./match";
export { suites } from "./suites";

/** A platform a case can be limited to. */
export type Platform = "ios" | "tvos" | "android" | "web";

/** One call and what it must return or throw. */
export interface CallStep {
  /** Member name as TypeScript spells it: `randomBytes`. */
  call: string;
  args?: Json[];
  /** Pattern the result must match. Without it any result passes. */
  returns?: Json;
  /** `code` of the error the call must throw, and patterns for its fields. */
  throws?: { code: string; [field: string]: Json };
  /** Name under which later steps of the case read the result: `{"$saved": "name.field"}`. */
  saves?: string;
}

/** One event the module must emit while a listener is subscribed. */
export interface EventStep {
  /** Event name as the spec spells it in camelCase: `batteryChanged`. */
  event: string;
  /** Milliseconds to wait for the event. */
  within: number;
  /** Pattern the payload must match. */
  emits: Json;
}

/** A pause, so that time passes on the device: a recording gets a length. */
export interface WaitStep {
  /** Milliseconds to wait. */
  wait: number;
}

export type Step = CallStep | EventStep | WaitStep;

/** One behavior of a module, as steps that run in order. */
export interface Case {
  name: string;
  /** Platforms the case applies to. Without it, every platform. */
  platforms?: Platform[];
  /** What the host must arrange for the case to run, such as an enrolled biometric. */
  needs?: string[];
  steps: Step[];
}

/** The behavior of one module. */
export interface Suite {
  /** Module name as the spec spells it: `Kv`. */
  module: string;
  cases: Case[];
}

/** Where a suite runs. */
export interface Host {
  platform: Platform;
  /** The `needs` this host arranges. */
  provides: readonly string[];
  /** Values every case can read with `{"$saved": "name"}`, such as a file's URI. */
  values?: Readonly<Record<string, string>>;
  /** Called before a case runs, so that the host can act during it. */
  onStart?(module: string, name: string): void;
}

/** How one case went. `blocked` is a case the host could not arrange; it is not a pass. */
export interface Result {
  module: string;
  case: string;
  status: "pass" | "fail" | "blocked";
  detail: string;
}

/** How long a call may take to settle. */
const CALL_TIMEOUT_MS = 30_000;

type Members = Record<string, (...args: unknown[]) => unknown>;

function timeout(ms: number, what: string): Promise<never> {
  return new Promise((_, reject) => {
    setTimeout(() => reject(new Error(`${what} within ${ms} ms`)), ms);
  });
}

/** Results that earlier steps of a case saved, by name. */
type Saved = Map<string, unknown>;

/** Runs a call step. Returns what is wrong, or `null`. */
async function runCall(
  module: Members,
  step: CallStep,
  saved: Saved,
): Promise<string | null> {
  let outcome: { returned: unknown } | { threw: unknown };
  try {
    const args = (step.args ?? []).map((arg) => decode(arg, saved));
    const result = module[step.call](...args);
    outcome = {
      returned: await Promise.race([
        result,
        timeout(CALL_TIMEOUT_MS, "the call did not settle"),
      ]),
    };
  } catch (error) {
    outcome = { threw: error };
  }

  if ("threw" in outcome) {
    const thrown = Object(outcome.threw) as Record<string, unknown>;
    const said = `threw ${String(outcome.threw)} (code ${describe(thrown.code)})`;
    if (!step.throws) {
      return said;
    }
    const wrong = Object.entries(step.throws).find(
      ([field, pattern]) => !matches(pattern, thrown[field]),
    );
    return wrong
      ? `${said}, want ${wrong[0]} ${JSON.stringify(wrong[1])}, got ${describe(thrown[wrong[0]])}`
      : null;
  }
  if (step.throws) {
    return `returned ${describe(outcome.returned)}, want error ${step.throws.code}`;
  }
  if (step.saves !== undefined) {
    saved.set(step.saves, outcome.returned);
  }
  return step.returns === undefined || matches(step.returns, outcome.returned)
    ? null
    : `returned ${describe(outcome.returned)}, want ${JSON.stringify(step.returns)}`;
}

/** Runs an event step. Returns what is wrong, or `null`. */
async function runEvent(
  module: Members,
  step: EventStep,
): Promise<string | null> {
  const subscribe = `on${step.event[0].toUpperCase()}${step.event.slice(1)}`;
  let subscription: { remove(): void } | undefined;
  try {
    const payload = await Promise.race([
      new Promise((resolve) => {
        subscription = module[subscribe](resolve) as { remove(): void };
      }),
      timeout(step.within, "no event arrived"),
    ]);
    return matches(step.emits, payload)
      ? null
      : `emitted ${describe(payload)}, want ${JSON.stringify(step.emits)}`;
  } catch (error) {
    return String(error);
  } finally {
    subscription?.remove();
  }
}

async function runCase(
  module: Members,
  steps: Step[],
  values: Host["values"] = {},
): Promise<string | null> {
  const saved: Saved = new Map(Object.entries(values));
  for (const [index, step] of steps.entries()) {
    if ("wait" in step) {
      await new Promise<void>((resolve) => setTimeout(resolve, step.wait));
      continue;
    }
    const name = "call" in step ? step.call : step.event;
    const wrong =
      "call" in step
        ? await runCall(module, step, saved)
        : await runEvent(module, step);
    if (wrong) {
      return `step ${index + 1} (${name}) ${wrong}`;
    }
  }
  return null;
}

/**
 * Runs every case of `suite` that applies to the host's platform against
 * `module`, the object the module's package exports.
 */
export async function runSuite(
  suite: Suite,
  module: object,
  host: Host,
): Promise<Result[]> {
  const results: Result[] = [];
  for (const test of suite.cases) {
    if (test.platforms && !test.platforms.includes(host.platform)) {
      continue;
    }
    const result = (status: Result["status"], detail: string): Result => ({
      module: suite.module,
      case: test.name,
      status,
      detail,
    });
    const missing = (test.needs ?? []).filter(
      (need) => !host.provides.includes(need),
    );
    if (missing.length > 0) {
      results.push(
        result("blocked", `the host does not provide ${missing.join(", ")}`),
      );
      continue;
    }
    host.onStart?.(suite.module, test.name);
    const wrong = await runCase(module as Members, test.steps, host.values);
    results.push(wrong ? result("fail", wrong) : result("pass", ""));
  }
  return results;
}
