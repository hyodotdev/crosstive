import { Platform } from "react-native";

/**
 * The platform as Crosstive's specs name it. React Native reports Apple TV
 * as `ios`, with `isTV` set.
 */
export const platform: "android" | "ios" | "tvos" | "web" =
  Platform.OS === "ios"
    ? Platform.isTV
      ? "tvos"
      : "ios"
    : Platform.OS === "android"
      ? "android"
      : "web";
