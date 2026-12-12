// Starts the app on the web: loads every Crosstive module, then the app, so
// module calls in the app's top level work as they do on iOS and Android.

import { AppRegistry } from "react-native";
import { getAssetByID } from "react-native-web/dist/modules/AssetRegistry";
import { start } from "crosstive/src/web";
__WEB_MODULE_IMPORTS__;
start({
  storage: "__NAME__",
  application: __WEB_APPLICATION__,
  modules: [__WEB_MODULES__],
  wasmUrl(asset) {
    const { httpServerLocation, name, type } = getAssetByID(asset);
    return `${httpServerLocation}/${name}.${type}`;
  },
  run() {
    require("../index");
    const rootTag = document.getElementById("root");
    AppRegistry.runApplication("__NAME__", {
      rootTag,
      // A page rendered for this URL is taken over; any other is drawn anew.
      hydrate: rootTag.dataset.url === location.pathname + location.search,
    });
  },
});
