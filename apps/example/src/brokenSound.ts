import { Image } from "react-native";

import { android } from "../crosstive.json";

/** URI of a sound whose second half is missing, so it fails while it plays. */
export function brokenSound(): string {
  const sound = Image.resolveAssetSource(require("../assets/broken-sound.m4a"));
  const uri = sound?.uri ?? "";
  // A release build for Android reports the name of a resource.
  return uri.includes("://")
    ? uri
    : `android.resource://${android.package}/raw/${uri}`;
}
