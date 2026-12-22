import { mediaUri } from "./assetUri";

/** `assets/sign-in.html`, which the web build holds. */
export const signInPage = `${window.location.origin}${mediaUri(
  require("../assets/sign-in.html"),
)}`;

/** Where the page returns to: this page, as a browser lets it return only here. */
export const redirectUrl = `${window.location.origin}${window.location.pathname}`;
