import { type Result, runSuite, suites } from "@crosstive/conformance";
import { AppleAuthentication } from "@crosstive/apple-authentication";
import { Application } from "@crosstive/application";
import { Audio } from "@crosstive/audio";
import { Crypto } from "@crosstive/crypto";
import { Device } from "@crosstive/device";
import { FileSystem } from "@crosstive/file-system";
import { GoogleSignIn } from "@crosstive/google-sign-in";
import { Haptics } from "@crosstive/haptics";
import { ImageManipulator } from "@crosstive/image-manipulator";
import { ImagePicker } from "@crosstive/image-picker";
import { InAppUpdates } from "@crosstive/in-app-updates";
import { KakaoLogin } from "@crosstive/kakao-login";
import { Kv } from "@crosstive/kv";
import { Localization } from "@crosstive/localization";
import { Location } from "@crosstive/location";
import { MediaLibrary } from "@crosstive/media-library";
import { NaverLogin } from "@crosstive/naver-login";
import { SecureStore } from "@crosstive/secure-store";
import { SystemUi } from "@crosstive/system-ui";
import { TrackingTransparency } from "@crosstive/tracking-transparency";
import { VideoCompressor } from "@crosstive/video-compressor";
import { VideoThumbnails } from "@crosstive/video-thumbnails";

import { brokenSound } from "./brokenSound";
import { platform } from "./platform";

/**
 * Runs the conformance suite of every official module on this device.
 * `onStart` receives each case before it runs.
 */
export async function runConformance(
  provides: string[],
  onStart: (module: string, name: string) => void,
): Promise<Result[]> {
  const scratch = FileSystem.cacheDirectory() + "conformance/";
  const values = {
    "broken-sound": brokenSound(),
    "scratch-directory": scratch,
    "scratch-copy": scratch + "copy.txt",
    "scratch-file": FileSystem.cacheDirectory() + "conformance.txt",
    ...(provides.includes("photos") && { photo: await newestPhoto() }),
    // The check scripts put the clip where each platform lets the app read it.
    video:
      platform === "android"
        ? "file:///sdcard/Download/crosstive-conformance-video.mp4"
        : FileSystem.cacheDirectory() + "conformance-video.mp4",
  };
  const host = {
    platform,
    provides,
    values,
    onStart(module: string, name: string) {
      onStart(module, name);
      if (module === "VideoCompressor" && name.startsWith("a running")) {
        // `video-compression`: a compression is running when the case starts.
        VideoCompressor.compress(values.video, {}).catch(() => undefined);
      }
    },
  };
  return [
    ...(await runSuite(suites.Kv, Kv, host)),
    ...(await runSuite(suites.Crypto, Crypto, host)),
    ...(await runSuite(suites.Device, Device, host)),
    ...(await runSuite(suites.Audio, Audio, host)),
    ...(await runSuite(suites.MediaLibrary, MediaLibrary, host)),
    ...(await runSuite(suites.Haptics, Haptics, host)),
    ...(await runSuite(suites.Localization, Localization, host)),
    ...(await runSuite(suites.Application, Application, host)),
    ...(await runSuite(
      suites.TrackingTransparency,
      TrackingTransparency,
      host,
    )),
    ...(await runSuite(suites.SystemUi, SystemUi, host)),
    ...(await runSuite(suites.SecureStore, SecureStore, host)),
    ...(await runSuite(suites.ImagePicker, ImagePicker, host)),
    ...(await runSuite(suites.ImageManipulator, ImageManipulator, host)),
    ...(await runSuite(suites.Location, Location, host)),
    ...(await runSuite(suites.AppleAuthentication, AppleAuthentication, host)),
    ...(await runSuite(suites.InAppUpdates, InAppUpdates, host)),
    ...(await runSuite(suites.FileSystem, FileSystem, host)),
    ...(await runSuite(suites.GoogleSignIn, GoogleSignIn, host)),
    ...(await runSuite(suites.KakaoLogin, KakaoLogin, host)),
    ...(await runSuite(suites.NaverLogin, NaverLogin, host)),
    ...(await runSuite(suites.VideoCompressor, VideoCompressor, host)),
    ...(await runSuite(suites.VideoThumbnails, VideoThumbnails, host)),
  ];
}

/** A `file://` URI of the newest photo in the library. */
async function newestPhoto(): Promise<string> {
  await MediaLibrary.requestPermission();
  const [photo] = await MediaLibrary.photos(0, 1);
  return MediaLibrary.thumbnail(photo.id, 64);
}
