// Starts the app on the web: loads every Crosstive module, then the app, so
// module calls in the app's top level work as they do on iOS and Android.

import { AppRegistry } from "react-native";
import { getAssetByID } from "react-native-web/dist/modules/AssetRegistry";
import { start } from "crosstive/src/web";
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
start({
  storage: "CrosstiveExample",
  application: { id: "io.github.hyodotdev.crosstive.example", version: "1.0.0", build: "1" },
  modules: [AppleAuthentication, Application, Audio, Crypto, Device, FileSystem, Echo, Host, GoogleSignIn, Haptics, ImageManipulator, ImagePicker, InAppUpdates, KakaoLogin, Kv, Localization, Location, MediaLibrary, NaverLogin, SecureStore, SystemUi, TrackingTransparency, VideoCompressor, VideoThumbnails],
  wasmUrl(asset) {
    const { httpServerLocation, name, type } = getAssetByID(asset);
    return `${httpServerLocation}/${name}.${type}`;
  },
  run() {
    require("../index");
    const rootTag = document.getElementById("root");
    AppRegistry.runApplication("CrosstiveExample", {
      rootTag,
      // A page rendered for this URL is taken over; any other is drawn anew.
      hydrate: rootTag.dataset.url === location.pathname + location.search,
    });
  },
});
