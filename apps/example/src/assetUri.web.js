import { getAssetByID } from "react-native-web/dist/modules/AssetRegistry";

/** URL of a file bundled with the app, given what `require` returned. */
function uri(asset) {
  const { httpServerLocation, name, type } = getAssetByID(asset);
  return `${httpServerLocation}/${name}.${type}`;
}

export { uri as mediaUri, uri as pictureUri };
