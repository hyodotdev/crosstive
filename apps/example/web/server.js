// Renders the app's pages to HTML. `crosstive build web` bundles this file when
// `web.output` in crosstive.json is `static` or `server`.

import { AppRegistry } from "react-native";
import { createWebServer } from "@crosstive/router/server";
import { startOnServer } from "crosstive/src/web";
import AppleAuthentication from "@crosstive/apple-authentication/generated/web/AppleAuthentication";
import Application from "@crosstive/application/generated/web/Application";
import Audio from "@crosstive/audio/generated/web/Audio";
import Crypto from "@crosstive/crypto/generated/web/Crypto";
import Device from "@crosstive/device/generated/web/Device";
import FileSystem from "@crosstive/file-system/generated/web/FileSystem";
import Echo from "@crosstive/fixture-echo/generated/web/Echo";
import Host from "@crosstive/fixture-host/generated/web/Host";
import GoogleSignIn from "@crosstive/google-sign-in/generated/web/GoogleSignIn";
import Haptics from "@crosstive/haptics/generated/web/Haptics";
import ImageManipulator from "@crosstive/image-manipulator/generated/web/ImageManipulator";
import ImagePicker from "@crosstive/image-picker/generated/web/ImagePicker";
import InAppUpdates from "@crosstive/in-app-updates/generated/web/InAppUpdates";
import KakaoLogin from "@crosstive/kakao-login/generated/web/KakaoLogin";
import Kv from "@crosstive/kv/generated/web/Kv";
import Localization from "@crosstive/localization/generated/web/Localization";
import Location from "@crosstive/location/generated/web/Location";
import MediaLibrary from "@crosstive/media-library/generated/web/MediaLibrary";
import NaverLogin from "@crosstive/naver-login/generated/web/NaverLogin";
import SecureStore from "@crosstive/secure-store/generated/web/SecureStore";
import SystemUi from "@crosstive/system-ui/generated/web/SystemUi";
import TrackingTransparency from "@crosstive/tracking-transparency/generated/web/TrackingTransparency";
import VideoCompressor from "@crosstive/video-compressor/generated/web/VideoCompressor";
import VideoThumbnails from "@crosstive/video-thumbnails/generated/web/VideoThumbnails";
;
startOnServer([AppleAuthentication, Application, Audio, Crypto, Device, FileSystem, Echo, Host, GoogleSignIn, Haptics, ImageManipulator, ImagePicker, InAppUpdates, KakaoLogin, Kv, Localization, Location, MediaLibrary, NaverLogin, SecureStore, SystemUi, TrackingTransparency, VideoCompressor, VideoThumbnails]);
require("../index");

globalThis.crosstiveWebServer = createWebServer(() =>
  AppRegistry.getApplication("CrosstiveExample", {}),
);
