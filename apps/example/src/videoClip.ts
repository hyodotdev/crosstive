import { FileSystem } from "@crosstive/file-system";

import { platform } from "./platform";

/** Where the check scripts put a short clip, so that the app can read it. */
export function videoClip(): string {
  return platform === "android"
    ? "file:///sdcard/Download/crosstive-conformance-video.mp4"
    : FileSystem.cacheDirectory() + "conformance-video.mp4";
}
