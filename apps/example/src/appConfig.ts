import { Platform } from "react-native";

import config from "../crosstive.json";
import { platform } from "./platform";

const plist: Record<string, unknown> = config.ios.infoPlist;
const entitlements: Record<string, unknown> = config.ios.entitlements;
const values: Record<string, unknown> = config.android.values;

/**
 * Whether `crosstive.json` sets a module's key on this platform: an
 * `Info.plist` key, or a name under `android.values`. Empty text is not set.
 */
export function hasKey(ios: string, android: string): boolean {
  const value = platform === "android" ? values[android] : plist[ios];
  return typeof value === "string" && value !== "";
}

/** Whether the iOS app carries the push entitlement. */
export const signedForPush = "aps-environment" in entitlements;

/** An iPad applies an orientation lock only to an app that requires the full screen. */
export const locksOrientation =
  !(Platform.OS === "ios" && Platform.isPad) ||
  plist.UIRequiresFullScreen === true;
