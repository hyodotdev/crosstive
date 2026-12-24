/** One comparison: what it checked and how it went. */
export interface Result {
  name: string;
  ok: boolean;
  detail: string;
  /** Set when the check could not run. It did not pass. */
  blocked?: true;
}

/** Spells a value so two equal values give the same text. */
export function describe(value: unknown): string {
  if (typeof value === "bigint") {
    return `${value}n`;
  }
  if (typeof value === "number") {
    return Object.is(value, -0) ? "-0" : String(value);
  }
  if (value instanceof ArrayBuffer) {
    const hex = Array.from(new Uint8Array(value), (byte) =>
      byte.toString(16).padStart(2, "0"),
    );
    return `bytes(${hex.join("")})`;
  }
  if (Array.isArray(value)) {
    return `[${value.map(describe).join(", ")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, field]) => `${key}: ${describe(field)}`);
    return `{${entries.join(", ")}}`;
  }
  return typeof value === "string" ? JSON.stringify(value) : String(value);
}

/** Collects the results of one run. */
export class Checks {
  readonly results: Result[] = [];

  constructor(private readonly prefix: string) {}

  equal(name: string, actual: unknown, expected: unknown): void {
    const [got, want] = [describe(actual), describe(expected)];
    const ok = got === want;
    this.results.push({
      name: `${this.prefix} ${name}`,
      ok,
      detail: ok ? got : `got ${got}, want ${want}`,
    });
  }

  /** Records a check this run could not arrange. */
  blocked(name: string, detail: string): void {
    this.results.push({
      name: `${this.prefix} ${name}`,
      ok: false,
      detail,
      blocked: true,
    });
  }

  /** Compares the fields of what `run` throws that `expected` names. */
  throws(name: string, run: () => unknown, expected: object): void {
    try {
      this.equal(name, `returned ${describe(run())}`, expected);
    } catch (error) {
      this.equal(name, pick(error, expected), expected);
    }
  }

  /** Compares the fields of what `promise` rejects with that `expected` names. */
  async rejects(
    name: string,
    promise: Promise<unknown>,
    expected: object,
  ): Promise<void> {
    try {
      this.equal(name, `resolved ${describe(await promise)}`, expected);
    } catch (error) {
      this.equal(name, pick(error, expected), expected);
    }
  }
}

function pick(error: unknown, shape: object): object {
  const source = Object(error) as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(shape).map((key) => [key, source[key]]),
  );
}

/** Resolves after `ms` milliseconds. */
export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
