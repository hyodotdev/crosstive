import { type Result, runSuite, suites } from "@crosstive/conformance";
import { AppleAuthentication } from "@crosstive/apple-authentication";
import { Application } from "@crosstive/application";
import { Audio } from "@crosstive/audio";
import { Brightness } from "@crosstive/brightness";
import { Clipboard } from "@crosstive/clipboard";
import { Crypto } from "@crosstive/crypto";
import { DatePicker } from "@crosstive/date-picker";
import { Device } from "@crosstive/device";
import { DocumentPicker } from "@crosstive/document-picker";
import { FileSystem } from "@crosstive/file-system";
import { FirebaseAnalytics } from "@crosstive/firebase-analytics";
import { FirebaseCrashlytics } from "@crosstive/firebase-crashlytics";
import { FirebaseMessaging } from "@crosstive/firebase-messaging";
import { GoogleMobileAds } from "@crosstive/google-mobile-ads";
import { GoogleSignIn } from "@crosstive/google-sign-in";
import { Haptics } from "@crosstive/haptics";
import { Images } from "@crosstive/image";
import { ImageManipulator } from "@crosstive/image-manipulator";
import { ImagePicker } from "@crosstive/image-picker";
import { InAppUpdates } from "@crosstive/in-app-updates";
import { KakaoLogin } from "@crosstive/kakao-login";
import { KeepAwake } from "@crosstive/keep-awake";
import { Kv } from "@crosstive/kv";
import { Localization } from "@crosstive/localization";
import { Location } from "@crosstive/location";
import { MediaLibrary } from "@crosstive/media-library";
import { NaverLogin } from "@crosstive/naver-login";
import { Network } from "@crosstive/network";
import { Notifications } from "@crosstive/notifications";
import { ScreenCapture } from "@crosstive/screen-capture";
import { ScreenOrientation } from "@crosstive/screen-orientation";
import { SecureStore } from "@crosstive/secure-store";
import { Sharing } from "@crosstive/sharing";
import { Speech } from "@crosstive/speech";
import { StoreReview } from "@crosstive/store-review";
import { SystemUi } from "@crosstive/system-ui";
import { TrackingTransparency } from "@crosstive/tracking-transparency";
import { VideoCompressor } from "@crosstive/video-compressor";
import { VideoThumbnails } from "@crosstive/video-thumbnails";
import { WebBrowser } from "@crosstive/web-browser";

import { hasAdMobAppId } from "./adMob";
import { hasKey, locksOrientation, signedForPush } from "./appConfig";
import { brokenSound } from "./brokenSound";
import { pictureBytes } from "./picture";
import { platform } from "./platform";
import { videoClip } from "./videoClip";

/**
 * Runs the conformance suite of every official module on this device.
 * `onStart` receives each case before it runs.
 */
export async function runConformance(
  provides: string[],
  onStart: (module: string, name: string) => void,
): Promise<Result[]> {
  const scratch = FileSystem.cacheDirectory() + "conformance/";
  const picture = FileSystem.cacheDirectory() + "conformance-picture.png";
  await FileSystem.writeBytes(picture, pictureBytes());
  const values = {
    "broken-sound": brokenSound(),
    picture,
    "scratch-directory": scratch,
    "scratch-copy": scratch + "copy.txt",
    "scratch-file": FileSystem.cacheDirectory() + "conformance.txt",
    ...(provides.includes("photos") && { photo: await newestPhoto() }),
    video: videoClip(),
  };
  /** Ends what `onStart` left listening for the case before. */
  let cancelling: { remove(): void } | undefined;
  const host = {
    platform,
    // The app writes `picture`, sets no Firebase keys, and acts in `onStart`.
    // The keys, the push entitlement, and the lock come from `crosstive.json`.
    provides: [
      ...provides,
      hasAdMobAppId ? "admob-app-id" : "admob-app-id-missing",
      hasKey("KAKAO_APP_KEY", "kakao_app_key")
        ? "kakao-app-key"
        : "kakao-app-key-missing",
      hasKey("NidClientID", "naver_client_id")
        ? "naver-client-id"
        : "naver-client-id-missing",
      ...(hasKey("GIDClientID", "google_web_client_id")
        ? []
        : ["google-client-id-missing"]),
      ...(signedForPush ? [] : ["apns-missing"]),
      ...(locksOrientation ? ["orientation-lock"] : []),
      // The voices of iOS and Apple TV report every word.
      ...(platform === "ios" || platform === "tvos" ? ["speech-words"] : []),
      "video-cancel",
      "picture",
      "firebase-missing",
      "clipboard-change",
      "speech-stop",
      "notification-arrival",
    ],
    values,
    onStart(module: string, name: string) {
      onStart(module, name);
      cancelling?.remove();
      cancelling = undefined;
      if (module === "VideoCompressor" && name.startsWith("cancel fails")) {
        // `video-cancel`: the case's own `compress` is running at a progress.
        cancelling = VideoCompressor.onProgress(() => VideoCompressor.cancel());
      }
      if (module === "VideoCompressor" && name.startsWith("a running")) {
        // `video-compression`: a compression is running when the case starts.
        // The case ends it with `cancel`, so its rejection is expected here.
        VideoCompressor.compress(values.video, {}).catch(() => undefined);
      }
      if (module === "Clipboard" && name === "onChanged reports a copy") {
        // `clipboard-change`: the copy comes while the case listens.
        setTimeout(() => Clipboard.setText("crosstive", {}), 1000);
      }
      if (module === "Speech" && name.startsWith("stop ends")) {
        // `speech-stop`: reading has started when the stop comes.
        setTimeout(() => Speech.stop(), 1000);
      }
      if (module === "Notifications" && name.startsWith("received reports")) {
        // `notification-arrival`: it arrives while the case listens.
        setTimeout(
          () =>
            Notifications.show({ id: "conformance-arrival", title: "Arrived" }),
          1000,
        );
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
    ...(await runSuite(suites.Clipboard, Clipboard, host)),
    ...(await runSuite(suites.KeepAwake, KeepAwake, host)),
    ...(await runSuite(suites.Network, Network, host)),
    ...(await runSuite(suites.Brightness, Brightness, host)),
    ...(await runSuite(suites.ScreenOrientation, ScreenOrientation, host)),
    ...(await runSuite(suites.ScreenCapture, ScreenCapture, host)),
    ...(await runSuite(suites.Images, Images, host)),
    ...(await runSuite(suites.DatePicker, DatePicker, host)),
    ...(await runSuite(suites.Speech, Speech, host)),
    ...(await runSuite(suites.DocumentPicker, DocumentPicker, host)),
    ...(await runSuite(suites.Sharing, Sharing, host)),
    ...(await runSuite(suites.WebBrowser, WebBrowser, host)),
    ...(await runSuite(suites.StoreReview, StoreReview, host)),
    ...(await runSuite(suites.Notifications, Notifications, host)),
    ...(await runSuite(suites.FirebaseMessaging, FirebaseMessaging, host)),
    ...(await runSuite(suites.FirebaseCrashlytics, FirebaseCrashlytics, host)),
    ...(await runSuite(suites.FirebaseAnalytics, FirebaseAnalytics, host)),
    ...(await runSuite(suites.GoogleMobileAds, GoogleMobileAds, host)),
  ];
}

/** A `file://` URI of the newest photo in the library. */
async function newestPhoto(): Promise<string> {
  await MediaLibrary.requestPermission();
  const [photo] = await MediaLibrary.photos(0, 1);
  return MediaLibrary.thumbnail(photo.id, 64);
}
