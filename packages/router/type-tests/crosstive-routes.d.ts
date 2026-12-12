// Written by @crosstive/router from the files under app/. Commit it, so the
// paths are checked where Metro does not run. Do not edit it.

import "@crosstive/router";

declare module "@crosstive/router" {
  interface RouteTable {
    "/": true;
    "/about": true;
    "/docs/[...path]": true;
    "/items/[id]": true;
    "/items/[id]/edit": true;
    "/settings": true;
  }

  interface ScreenTable {
    "(tabs)": true;
    "+not-found": true;
    about: true;
    "docs/[...path]": true;
    index: true;
    "items/[id]": true;
    "items/[id]/edit": true;
    settings: true;
  }
}
