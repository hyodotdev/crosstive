import { Platform } from "react-native";

import { AgeRange } from "@crosstive/age-range";
import { Alarms } from "@crosstive/alarms";
import { AppIcon } from "@crosstive/app-icon";
import { AppIntegrity } from "@crosstive/app-integrity";
import { AppIntents } from "@crosstive/app-intents";
import { BackgroundLocation } from "@crosstive/background-location";
import { BackgroundTasks } from "@crosstive/background-tasks";
import { Bluetooth } from "@crosstive/bluetooth";
import { Calls } from "@crosstive/calls";
import { Camera } from "@crosstive/camera";
import { type Result, runSuite, suites } from "@crosstive/conformance";
import { AppleAuthentication } from "@crosstive/apple-authentication";
import { Application } from "@crosstive/application";
import { Audio } from "@crosstive/audio";
import { BarcodeScanner } from "@crosstive/barcode-scanner";
import { Brightness } from "@crosstive/brightness";
import { Calendar } from "@crosstive/calendar";
import { Clipboard } from "@crosstive/clipboard";
import { Composer } from "@crosstive/composer";
import { Contacts } from "@crosstive/contacts";
import { Crypto } from "@crosstive/crypto";
import { DatePicker } from "@crosstive/date-picker";
import { Device } from "@crosstive/device";
import { Diagnostics } from "@crosstive/diagnostics";
import { DocumentPicker } from "@crosstive/document-picker";
import { DocumentScanner } from "@crosstive/document-scanner";
import { FileSystem } from "@crosstive/file-system";
import { FirebaseAnalytics } from "@crosstive/firebase-analytics";
import { FirebaseCrashlytics } from "@crosstive/firebase-crashlytics";
import { FirebaseMessaging } from "@crosstive/firebase-messaging";
import { FirebaseRemoteConfig } from "@crosstive/firebase-remote-config";
import { Foldable } from "@crosstive/foldable";
import { GoogleMobileAds } from "@crosstive/google-mobile-ads";
import { GoogleSignIn } from "@crosstive/google-sign-in";
import { Haptics } from "@crosstive/haptics";
import { Health } from "@crosstive/health";
import { Images } from "@crosstive/image";
import { ImageManipulator } from "@crosstive/image-manipulator";
import { ImagePicker } from "@crosstive/image-picker";
import { InAppUpdates } from "@crosstive/in-app-updates";
import { Intents } from "@crosstive/intents";
import { KakaoLogin } from "@crosstive/kakao-login";
import { KeepAwake } from "@crosstive/keep-awake";
import { Kv } from "@crosstive/kv";
import { LiveActivities } from "@crosstive/live-activities";
import { LocalDiscovery } from "@crosstive/local-discovery";
import { Localization } from "@crosstive/localization";
import { Location } from "@crosstive/location";
import { Maps } from "@crosstive/maps";
import { MediaLibrary } from "@crosstive/media-library";
import { NaverLogin } from "@crosstive/naver-login";
import { Network } from "@crosstive/network";
import { Nfc } from "@crosstive/nfc";
import { Notifications } from "@crosstive/notifications";
import { OnDeviceAi } from "@crosstive/on-device-ai";
import { Passkeys } from "@crosstive/passkeys";
import { Payments } from "@crosstive/payments";
import { Pdf } from "@crosstive/pdf";
import { Print } from "@crosstive/print";
import { QuickActions } from "@crosstive/quick-actions";
import { ScreenCapture } from "@crosstive/screen-capture";
import { ScreenOrientation } from "@crosstive/screen-orientation";
import { SecureStore } from "@crosstive/secure-store";
import { Sensors } from "@crosstive/sensors";
import { ShareReceiver } from "@crosstive/share-receiver";
import { Sharing } from "@crosstive/sharing";
import { Sockets } from "@crosstive/sockets";
import { Speech } from "@crosstive/speech";
import { SpeechRecognition } from "@crosstive/speech-recognition";
import { Spotlight } from "@crosstive/spotlight";
import { Sqlite } from "@crosstive/sqlite";
import { StoreReview } from "@crosstive/store-review";
import { Symbols } from "@crosstive/symbols";
import { SystemUi } from "@crosstive/system-ui";
import { TextRecognition } from "@crosstive/text-recognition";
import { TrackingTransparency } from "@crosstive/tracking-transparency";
import { Transfer } from "@crosstive/transfer";
import { Translator } from "@crosstive/translator";
import { Updates } from "@crosstive/updates";
import { VideoCompressor } from "@crosstive/video-compressor";
import { VideoThumbnails } from "@crosstive/video-thumbnails";
import { VisualEffects } from "@crosstive/visual-effects";
import { WalletPasses } from "@crosstive/wallet-passes";
import { WebBrowser } from "@crosstive/web-browser";
import { WebViews } from "@crosstive/web-views";
import { Widgets } from "@crosstive/widgets";
import { Wifi } from "@crosstive/wifi";
import { Zip } from "@crosstive/zip";

import { hasAdMobAppId } from "./adMob";
import { hasKey, locksOrientation, signedForPush } from "./appConfig";
import { mediaUri } from "./assetUri";
import { pictureFiles } from "./picture";
import { platform } from "./platform";
import { videoClip } from "./videoClip";

/** One empty page. */
const emptyPdf = `%PDF-1.4
1 0 obj <</Type /Catalog /Pages 2 0 R>> endobj
2 0 obj <</Type /Pages /Kids [3 0 R] /Count 1>> endobj
3 0 obj <</Type /Page /Parent 2 0 R /MediaBox [0 0 200 200]>> endobj
trailer <</Root 1 0 R>>
`;

/** The URI of a picture with these bytes: a file, or a `blob:` URL on the web. */
async function pictureFile(
  name: string,
  bytes: Uint8Array<ArrayBuffer>,
): Promise<string> {
  if (platform === "web")
    return URL.createObjectURL(await new Response(bytes).blob());
  const uri = `${FileSystem.cacheDirectory()}conformance-${name}`;
  await FileSystem.writeBytes(uri, bytes);
  return uri;
}

/**
 * Runs the conformance suite of every official module on this device.
 * `onStart` receives each case before it runs.
 */
export async function runConformance(
  provides: string[],
  onStart: (module: string, name: string) => void,
): Promise<Result[]> {
  const scratch = FileSystem.cacheDirectory() + "conformance/";
  const picture = await pictureFile("picture.png", pictureFiles.plain);
  const broken = await pictureFile("broken.jpg", pictureFiles.broken);
  const qr = await pictureFile("qr.png", pictureFiles.qr);
  const text = await pictureFile("text.jpg", pictureFiles.text);
  const upcA = await pictureFile("upc-a.png", pictureFiles.upcA);
  const document = FileSystem.cacheDirectory() + "conformance-report.pdf";
  await FileSystem.writeText(document, emptyPdf);
  const zip = FileSystem.cacheDirectory() + "conformance-zip";
  await FileSystem.makeDirectory(zip);
  await FileSystem.writeText(zip + "/letter.txt", "héllo!");
  // A phone asks here, once. A script has already allowed both.
  if (provides.includes("contacts")) await Contacts.requestPermission();
  if (provides.includes("calendar")) {
    await Calendar.requestPermission();
    await clearCalendar();
  }
  const now = Date.now();
  const values = {
    "broken-picture": broken,
    // Its second half is missing, so it fails while it plays.
    "broken-sound": mediaUri(require("../assets/broken-sound.m4a")),
    "day-ago": now - 24 * 60 * 60 * 1000,
    document,
    now,
    "pdf-broken": broken,
    "pdf-file": mediaUri(require("../assets/coastal-walks.pdf")),
    "pdf-locked": mediaUri(require("../assets/locked.pdf")),
    "pdf-missing": scratch + "missing.pdf",
    picture,
    "qr-picture": qr,
    "scratch-directory": scratch,
    "sound-long": mediaUri(require("../assets/low-tide.m4a")),
    "sound-short": mediaUri(require("../assets/chime.m4a")),
    "scratch-copy": scratch + "copy.txt",
    "scratch-file": FileSystem.cacheDirectory() + "conformance.txt",
    ...(provides.includes("photos") && { photo: await newestPhoto() }),
    "text-picture": text,
    "upc-a-picture": upcA,
    video: videoClip(),
    "zip-file": zip + ".zip",
    "zip-folder": zip,
    "zip-letter": zip + "/letter.txt",
    "zip-missing": zip + "/missing.zip",
    "zip-target": zip + "-opened",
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
      ...(platform === "tvos" ? [] : await aiNeeds()),
      ...(platform !== "web" &&
      (await MediaLibrary.permission()) === "not-asked"
        ? ["photos-not-asked"]
        : []),
      "video-cancel",
      "picture",
      "broken-picture",
      "text-picture",
      "barcode-pictures",
      "transfer-progress",
      "transfer-resume",
      "transfer-running",
      "transfer-cancel",
      "firebase-missing",
      "clipboard-change",
      "speech-stop",
      "notification-arrival",
      "document-file",
      "pdf-files",
      // Android reads text since version 15, or with a system update.
      ...(platform === "android" && Number(Platform.Version) < 35
        ? []
        : ["pdf-text"]),
      "zip-files",
      "zip-progress",
    ],
    values,
    onStart(module: string, name: string) {
      onStart(module, name);
      cancelling?.remove();
      cancelling = undefined;
      if (module === "VideoCompressor" && name.startsWith("cancel fails")) {
        // `video-cancel`: the case's own `compress` is running at a progress.
        cancelling = VideoCompressor.onProgressed(() =>
          VideoCompressor.cancel(),
        );
      }
      if (module === "VideoCompressor" && name.startsWith("a running")) {
        // `video-compression`: a compression is running when the case starts.
        // The case ends it with `cancel`, so its rejection is expected here.
        VideoCompressor.compress(values.video, {}).catch(() => undefined);
      }
      if (module === "OnDeviceAi" && name.startsWith("an answer being")) {
        // `on-device-answer`: the case ends it with `cancel`.
        OnDeviceAi.generate(STORY).catch(() => undefined);
      }
      if (module === "OnDeviceAi" && name.startsWith("cancel fails")) {
        // `on-device-cancel`: the case's own answer has begun by then.
        cancelling = OnDeviceAi.onTextChanged(() => OnDeviceAi.cancel());
      }
      if (module === "Clipboard" && name === "onChanged reports a copy") {
        // `clipboard-change`: the copy comes while the case listens.
        setTimeout(() => Clipboard.setText("crosstive", {}), 1000);
      }
      if (module === "Speech" && name.startsWith("stop ends")) {
        // `speech-stop`: reading has started when the stop comes.
        setTimeout(() => Speech.stop(), 1000);
      }
      if (module === "Zip" && name.startsWith("packing tells")) {
        // `zip-progress`: packing starts while the case listens.
        setTimeout(() => Zip.pack([zip], values["zip-file"]), 1000);
      }
      if (module === "Transfer" && name.startsWith("a running")) {
        // `transfer-progress`: the download runs while the case listens.
        setTimeout(() => download("conformance-progress", PICTURE), 1000);
      }
      if (module === "Transfer" && name.startsWith("an ID is busy")) {
        // `transfer-running`: no computer has this address, so it never ends.
        download("conformance-running", "https://192.0.2.1/");
      }
      if (module === "Transfer" && name.startsWith("resume")) {
        // `transfer-resume`: only the first download of the case is cancelled.
        cancelling = Transfer.onProgressed(({ id }) => {
          if (id !== "conformance-resume") return;
          cancelling?.remove();
          Transfer.cancel(id);
        });
      }
      if (module === "Transfer" && name.startsWith("cancel fails")) {
        // `transfer-cancel`: the case's own download is running by then.
        setTimeout(() => Transfer.cancel("conformance-cancel"), 1000);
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
    ...(await runSuite(suites.Sqlite, Sqlite, host)),
    ...(await runSuite(suites.Transfer, Transfer, host)),
    ...(await runSuite(suites.Sensors, Sensors, host)),
    ...(await runSuite(suites.BarcodeScanner, BarcodeScanner, host)),
    ...(await runSuite(suites.Contacts, Contacts, host)),
    ...(await runSuite(suites.Calendar, Calendar, host)),
    ...(await runSuite(suites.Composer, Composer, host)),
    ...(await runSuite(suites.Print, Print, host)),
    ...(await runSuite(suites.OnDeviceAi, OnDeviceAi, host)),
    ...(await runSuite(suites.VisualEffects, VisualEffects, host)),
    ...(await runSuite(suites.BackgroundTasks, BackgroundTasks, host)),
    ...(await runSuite(suites.Camera, Camera, host)),
    ...(await runSuite(suites.AppIntegrity, AppIntegrity, host)),
    ...(await runSuite(suites.AgeRange, AgeRange, host)),
    ...(await runSuite(suites.SpeechRecognition, SpeechRecognition, host)),
    ...(await runSuite(suites.Intents, Intents, host)),
    ...(await runSuite(suites.QuickActions, QuickActions, host)),
    ...(await runSuite(suites.Symbols, Symbols, host)),
    ...(await runSuite(suites.BackgroundLocation, BackgroundLocation, host)),
    ...(await runSuite(suites.AppIcon, AppIcon, host)),
    ...(await runSuite(suites.Passkeys, Passkeys, host)),
    ...(await runSuite(suites.Maps, Maps, host)),
    ...(await runSuite(suites.WebViews, WebViews, host)),
    ...(await runSuite(suites.DocumentScanner, DocumentScanner, host)),
    ...(await runSuite(suites.TextRecognition, TextRecognition, host)),
    ...(await runSuite(suites.Translator, Translator, host)),
    ...(await runSuite(suites.Zip, Zip, host)),
    ...(await runSuite(suites.ShareReceiver, ShareReceiver, host)),
    ...(await runSuite(suites.Pdf, Pdf, host)),
    ...(await runSuite(suites.Bluetooth, Bluetooth, host)),
    ...(await runSuite(suites.Nfc, Nfc, host)),
    ...(await runSuite(suites.Health, Health, host)),
    ...(await runSuite(suites.LiveActivities, LiveActivities, host)),
    ...(await runSuite(suites.Widgets, Widgets, host)),
    ...(await runSuite(suites.Updates, Updates, host)),
    ...(await runSuite(suites.Diagnostics, Diagnostics, host)),
    ...(await runSuite(suites.Sockets, Sockets, host)),
    ...(await runSuite(suites.LocalDiscovery, LocalDiscovery, host)),
    ...(await runSuite(
      suites.FirebaseRemoteConfig,
      FirebaseRemoteConfig,
      host,
    )),
    ...(await runSuite(suites.Calls, Calls, host)),
    ...(await runSuite(suites.Payments, Payments, host)),
    ...(await runSuite(suites.Alarms, Alarms, host)),
    ...(await runSuite(suites.AppIntents, AppIntents, host)),
    ...(await runSuite(suites.Spotlight, Spotlight, host)),
    ...(await runSuite(suites.Wifi, Wifi, host)),
    ...(await runSuite(suites.Foldable, Foldable, host)),
    ...(await runSuite(suites.WalletPasses, WalletPasses, host)),
  ];
}

const STORY = "Write a story of ten long paragraphs about a lighthouse.";

/** What the device's language model lets the suite run. */
async function aiNeeds(): Promise<string[]> {
  switch (await OnDeviceAi.availability()) {
    case "available": {
      const answers = await OnDeviceAi.generate("Say OK.").then(
        () => ["on-device-answers", "on-device-answer", "on-device-cancel"],
        () => [],
      );
      return ["on-device-model", ...answers];
    }
    case "turned-off":
    case "unavailable":
      return ["on-device-model-missing"];
    default:
      return [];
  }
}

const PICTURE = "https://crosstive.hyo.dev/platforms.webp";

/** Runs a download beside a case. The case may end it, so it can fail. */
function download(id: string, url: string): void {
  const to = `${FileSystem.cacheDirectory()}${id}`;
  Transfer.download(id, url, to).catch(() => undefined);
}

/** Removes the events and calendars of a run that failed halfway. */
async function clearCalendar(): Promise<void> {
  const isOurs = ({ title }: { title: string }) =>
    title.startsWith("Zqcrosstive");
  const calendars = (await Calendar.calendars()).filter(isOurs);
  for (const { id } of calendars) await Calendar.removeCalendar(id);
  const year = { from: Date.UTC(2031, 0), to: Date.UTC(2032, 0) };
  let left = (await Calendar.events(year)).find(isOurs);
  while (left) {
    // One series may go with another, so each round looks again.
    await Calendar.remove(left.id);
    left = (await Calendar.events(year)).find(isOurs);
  }
}

/** A `file://` URI of the newest photo in the library. */
async function newestPhoto(): Promise<string> {
  await MediaLibrary.requestPermission();
  const [photo] = await MediaLibrary.photos({ limit: 1 });
  return MediaLibrary.thumbnail(photo.id, 64);
}
