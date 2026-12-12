const { getDefaultConfig } = require("@react-native/metro-config");
const { withRouter } = require("@crosstive/router/metro");

// `withRouter` lists the files under app/ for App.tsx, and for the types in
// crosstive-routes.d.ts that check every path.
module.exports = withRouter(getDefaultConfig(__dirname));
