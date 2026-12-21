import config from "../crosstive.json";
import { platform } from "./platform";

const plist: Record<string, unknown> = config.ios.infoPlist;
const android: Record<string, unknown> = config.android;
const metaData = Object(android.metaData) as object;

/** Whether `crosstive.json` sets the AdMob app ID of this platform. */
export const hasAdMobAppId =
  platform === "android"
    ? "com.google.android.gms.ads.APPLICATION_ID" in metaData
    : "GADApplicationIdentifier" in plist;
