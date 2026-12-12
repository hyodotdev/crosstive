// Written by @crosstive/router from the files under app/. Commit it, so the
// paths are checked where Metro does not run. Do not edit it.

import "@crosstive/router";

declare module "@crosstive/router" {
  interface RouteTable {
    "/": true;
  }

  interface ScreenTable {
    index: true;
  }
}
