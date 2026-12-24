// Starts the app on the web: loads every Crosstive module, then the app, so
// module calls in the app's top level work as they do on iOS and Android.

import { AppRegistry } from "react-native";
import { getAssetByID } from "react-native-web/dist/modules/AssetRegistry";
import { start } from "crosstive/src/web";
import AgeRange from "@crosstive/age-range/generated/web/AgeRange";
import Alarms from "@crosstive/alarms/generated/web/Alarms";
import AppIcon from "@crosstive/app-icon/generated/web/AppIcon";
import AppIntegrity from "@crosstive/app-integrity/generated/web/AppIntegrity";
import AppIntents from "@crosstive/app-intents/generated/web/AppIntents";
import AppleAuthentication from "@crosstive/apple-authentication/generated/web/AppleAuthentication";
import Application from "@crosstive/application/generated/web/Application";
import Audio from "@crosstive/audio/generated/web/Audio";
import BackgroundLocation from "@crosstive/background-location/generated/web/BackgroundLocation";
import BackgroundTasks from "@crosstive/background-tasks/generated/web/BackgroundTasks";
import BarcodeScanner from "@crosstive/barcode-scanner/generated/web/BarcodeScanner";
import Bluetooth from "@crosstive/bluetooth/generated/web/Bluetooth";
import Brightness from "@crosstive/brightness/generated/web/Brightness";
import Calendar from "@crosstive/calendar/generated/web/Calendar";
import Calls from "@crosstive/calls/generated/web/Calls";
import Camera from "@crosstive/camera/generated/web/Camera";
import Clipboard from "@crosstive/clipboard/generated/web/Clipboard";
import Composer from "@crosstive/composer/generated/web/Composer";
import Contacts from "@crosstive/contacts/generated/web/Contacts";
import Controls from "@crosstive/controls/generated/web/Controls";
import Crypto from "@crosstive/crypto/generated/web/Crypto";
import DatePicker from "@crosstive/date-picker/generated/web/DatePicker";
import Device from "@crosstive/device/generated/web/Device";
import Diagnostics from "@crosstive/diagnostics/generated/web/Diagnostics";
import DocumentPicker from "@crosstive/document-picker/generated/web/DocumentPicker";
import DocumentScanner from "@crosstive/document-scanner/generated/web/DocumentScanner";
import FileSystem from "@crosstive/file-system/generated/web/FileSystem";
import FirebaseAnalytics from "@crosstive/firebase-analytics/generated/web/FirebaseAnalytics";
import FirebaseCrashlytics from "@crosstive/firebase-crashlytics/generated/web/FirebaseCrashlytics";
import FirebaseMessaging from "@crosstive/firebase-messaging/generated/web/FirebaseMessaging";
import FirebaseRemoteConfig from "@crosstive/firebase-remote-config/generated/web/FirebaseRemoteConfig";
import Echo from "@crosstive/fixture-echo/generated/web/Echo";
import Host from "@crosstive/fixture-host/generated/web/Host";
import Swatches from "@crosstive/fixture-swatch/generated/web/Swatches";
import Foldable from "@crosstive/foldable/generated/web/Foldable";
import GoogleMobileAds from "@crosstive/google-mobile-ads/generated/web/GoogleMobileAds";
import GoogleSignIn from "@crosstive/google-sign-in/generated/web/GoogleSignIn";
import Haptics from "@crosstive/haptics/generated/web/Haptics";
import Health from "@crosstive/health/generated/web/Health";
import Images from "@crosstive/image/generated/web/Images";
import ImageManipulator from "@crosstive/image-manipulator/generated/web/ImageManipulator";
import ImagePicker from "@crosstive/image-picker/generated/web/ImagePicker";
import InAppUpdates from "@crosstive/in-app-updates/generated/web/InAppUpdates";
import Intents from "@crosstive/intents/generated/web/Intents";
import KakaoLogin from "@crosstive/kakao-login/generated/web/KakaoLogin";
import KeepAwake from "@crosstive/keep-awake/generated/web/KeepAwake";
import Kv from "@crosstive/kv/generated/web/Kv";
import LiveActivities from "@crosstive/live-activities/generated/web/LiveActivities";
import LivePhotos from "@crosstive/live-photos/generated/web/LivePhotos";
import LocalDiscovery from "@crosstive/local-discovery/generated/web/LocalDiscovery";
import Localization from "@crosstive/localization/generated/web/Localization";
import Location from "@crosstive/location/generated/web/Location";
import Maps from "@crosstive/maps/generated/web/Maps";
import MediaLibrary from "@crosstive/media-library/generated/web/MediaLibrary";
import NaverLogin from "@crosstive/naver-login/generated/web/NaverLogin";
import Network from "@crosstive/network/generated/web/Network";
import Nfc from "@crosstive/nfc/generated/web/Nfc";
import Notifications from "@crosstive/notifications/generated/web/Notifications";
import OnDeviceAi from "@crosstive/on-device-ai/generated/web/OnDeviceAi";
import Passkeys from "@crosstive/passkeys/generated/web/Passkeys";
import Payments from "@crosstive/payments/generated/web/Payments";
import Pdf from "@crosstive/pdf/generated/web/Pdf";
import Print from "@crosstive/print/generated/web/Print";
import QuickActions from "@crosstive/quick-actions/generated/web/QuickActions";
import ScreenCapture from "@crosstive/screen-capture/generated/web/ScreenCapture";
import ScreenOrientation from "@crosstive/screen-orientation/generated/web/ScreenOrientation";
import SecureStore from "@crosstive/secure-store/generated/web/SecureStore";
import Sensors from "@crosstive/sensors/generated/web/Sensors";
import ShareReceiver from "@crosstive/share-receiver/generated/web/ShareReceiver";
import Sharing from "@crosstive/sharing/generated/web/Sharing";
import Sockets from "@crosstive/sockets/generated/web/Sockets";
import Speech from "@crosstive/speech/generated/web/Speech";
import SpeechRecognition from "@crosstive/speech-recognition/generated/web/SpeechRecognition";
import Spotlight from "@crosstive/spotlight/generated/web/Spotlight";
import Sqlite from "@crosstive/sqlite/generated/web/Sqlite";
import StoreReview from "@crosstive/store-review/generated/web/StoreReview";
import Symbols from "@crosstive/symbols/generated/web/Symbols";
import SystemUi from "@crosstive/system-ui/generated/web/SystemUi";
import TextRecognition from "@crosstive/text-recognition/generated/web/TextRecognition";
import TrackingTransparency from "@crosstive/tracking-transparency/generated/web/TrackingTransparency";
import Transfer from "@crosstive/transfer/generated/web/Transfer";
import Translator from "@crosstive/translator/generated/web/Translator";
import Updates from "@crosstive/updates/generated/web/Updates";
import VideoPlayer from "@crosstive/video/generated/web/VideoPlayer";
import VideoCompressor from "@crosstive/video-compressor/generated/web/VideoCompressor";
import VideoThumbnails from "@crosstive/video-thumbnails/generated/web/VideoThumbnails";
import VisualEffects from "@crosstive/visual-effects/generated/web/VisualEffects";
import WalletPasses from "@crosstive/wallet-passes/generated/web/WalletPasses";
import WebBrowser from "@crosstive/web-browser/generated/web/WebBrowser";
import WebViews from "@crosstive/web-views/generated/web/WebViews";
import Widgets from "@crosstive/widgets/generated/web/Widgets";
import Wifi from "@crosstive/wifi/generated/web/Wifi";
import Zip from "@crosstive/zip/generated/web/Zip";
;
start({
  storage: "CrosstiveExample",
  application: { id: "io.github.hyodotdev.crosstive.example", version: "1.0.0", build: "1" },
  modules: [AgeRange, Alarms, AppIcon, AppIntegrity, AppIntents, AppleAuthentication, Application, Audio, BackgroundLocation, BackgroundTasks, BarcodeScanner, Bluetooth, Brightness, Calendar, Calls, Camera, Clipboard, Composer, Contacts, Controls, Crypto, DatePicker, Device, Diagnostics, DocumentPicker, DocumentScanner, FileSystem, FirebaseAnalytics, FirebaseCrashlytics, FirebaseMessaging, FirebaseRemoteConfig, Echo, Host, Swatches, Foldable, GoogleMobileAds, GoogleSignIn, Haptics, Health, Images, ImageManipulator, ImagePicker, InAppUpdates, Intents, KakaoLogin, KeepAwake, Kv, LiveActivities, LivePhotos, LocalDiscovery, Localization, Location, Maps, MediaLibrary, NaverLogin, Network, Nfc, Notifications, OnDeviceAi, Passkeys, Payments, Pdf, Print, QuickActions, ScreenCapture, ScreenOrientation, SecureStore, Sensors, ShareReceiver, Sharing, Sockets, Speech, SpeechRecognition, Spotlight, Sqlite, StoreReview, Symbols, SystemUi, TextRecognition, TrackingTransparency, Transfer, Translator, Updates, VideoPlayer, VideoCompressor, VideoThumbnails, VisualEffects, WalletPasses, WebBrowser, WebViews, Widgets, Wifi, Zip],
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
