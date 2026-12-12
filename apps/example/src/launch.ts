import { useEffect, useState } from "react";
import { Linking, Platform, Settings } from "react-native";

/** The launch argument on iOS and tvOS, and the URL parameter elsewhere. */
const CHECKS = "crosstiveChecks";

/** What opened the app asked for. */
export interface Launch {
  /**
   * The conformance `needs` that `scripts/run-*.sh` arranged on this device.
   * `null` when a person opened the app.
   */
  checks: string[] | null;
  /** The sample a link names, as in `crosstive-example://?sample=notes`. */
  sample: string | null;
}

async function readLaunch(): Promise<Launch> {
  const url = await Linking.getInitialURL();
  const parameter = (name: string) =>
    new RegExp(`[?&]${name}=([^&#]*)`).exec(url ?? "")?.[1] ?? null;
  // iOS and tvOS expose launch arguments as settings. Android has no such
  // channel, so the script starts the activity with a URL.
  const checks: unknown =
    Platform.OS === "ios" ? Settings.get(CHECKS) : parameter(CHECKS);
  return {
    checks:
      typeof checks === "string"
        ? checks.split(",").filter((need) => need !== "run")
        : null,
    sample: parameter("sample"),
  };
}

/** `null` until it is read. */
export function useLaunch(): Launch | null {
  const [launch, setLaunch] = useState<Launch | null>(null);
  useEffect(() => {
    readLaunch().then(setLaunch);
  }, []);
  return launch;
}
