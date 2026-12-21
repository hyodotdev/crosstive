import type { Suite } from "./index";

import appleAuthentication from "../suites/apple-authentication.json";
import application from "../suites/application.json";
import audio from "../suites/audio.json";
import crypto from "../suites/crypto.json";
import device from "../suites/device.json";
import fileSystem from "../suites/file-system.json";
import googleSignIn from "../suites/google-sign-in.json";
import haptics from "../suites/haptics.json";
import imageManipulator from "../suites/image-manipulator.json";
import imagePicker from "../suites/image-picker.json";
import inAppUpdates from "../suites/in-app-updates.json";
import kakaoLogin from "../suites/kakao-login.json";
import kv from "../suites/kv.json";
import localization from "../suites/localization.json";
import location from "../suites/location.json";
import mediaLibrary from "../suites/media-library.json";
import naverLogin from "../suites/naver-login.json";
import secureStore from "../suites/secure-store.json";
import systemUi from "../suites/system-ui.json";
import trackingTransparency from "../suites/tracking-transparency.json";
import videoCompressor from "../suites/video-compressor.json";
import videoThumbnails from "../suites/video-thumbnails.json";

/** The suite of every official module, by module name. */
export const suites = {
  AppleAuthentication: appleAuthentication as Suite,
  Application: application as Suite,
  Audio: audio as Suite,
  Crypto: crypto as Suite,
  Device: device as Suite,
  FileSystem: fileSystem as Suite,
  GoogleSignIn: googleSignIn as Suite,
  Haptics: haptics as Suite,
  ImageManipulator: imageManipulator as Suite,
  ImagePicker: imagePicker as Suite,
  InAppUpdates: inAppUpdates as Suite,
  KakaoLogin: kakaoLogin as Suite,
  Kv: kv as Suite,
  Localization: localization as Suite,
  Location: location as Suite,
  MediaLibrary: mediaLibrary as Suite,
  NaverLogin: naverLogin as Suite,
  SecureStore: secureStore as Suite,
  SystemUi: systemUi as Suite,
  TrackingTransparency: trackingTransparency as Suite,
  VideoCompressor: videoCompressor as Suite,
  VideoThumbnails: videoThumbnails as Suite,
};
