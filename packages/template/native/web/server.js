// Renders the app's pages to HTML. `crosstive build web` bundles this file when
// `web.output` in crosstive.json is `static` or `server`.

import { AppRegistry } from "react-native";
import { createWebServer } from "@crosstive/router/server";
import { startOnServer } from "crosstive/src/web";
__WEB_MODULE_IMPORTS__;
startOnServer([__WEB_MODULES__]);
require("../index");

globalThis.crosstiveWebServer = createWebServer(() =>
  AppRegistry.getApplication("__NAME__", {}),
);
