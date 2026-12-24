import { Image } from "react-native";

import { android } from "../crosstive.json";

/** URI of a picture bundled with the app, given what `require` returned. */
export function pictureUri(picture: number): string {
  return Image.resolveAssetSource(picture)?.uri ?? "";
}

/** URI of a sound, a video, or a photo's file bundled with the app. */
export function mediaUri(media: number, folder = "raw"): string {
  const uri = pictureUri(media);
  // A release build for Android reports the name of a resource.
  return uri.includes("://")
    ? uri
    : `android.resource://${android.package}/${folder}/${uri}`;
}
