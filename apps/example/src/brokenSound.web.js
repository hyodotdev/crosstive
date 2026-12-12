import { getAssetByID } from "react-native-web/dist/modules/AssetRegistry";

/** URL of a sound whose second half is missing, so it fails while it plays. */
export function brokenSound() {
  const { httpServerLocation, name, type } = getAssetByID(
    require("../assets/broken-sound.m4a"),
  );
  return `${httpServerLocation}/${name}.${type}`;
}
