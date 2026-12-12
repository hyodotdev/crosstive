import assert from "node:assert/strict";
import { test } from "node:test";

import { excerpt, highlight, search } from "./search.mjs";

const entry = (page, heading, text, tab = "Modules") => ({
  tab,
  page,
  heading,
  text,
  href: `/${page.toLowerCase()}${heading ? `#${heading.toLowerCase()}` : ""}`,
});

const entries = [
  entry("Build for the stores", "", "Make the files the stores take."),
  entry("Kv", "", "Keep values between launches."),
  entry("Kv", "set", "Stores a string under a key."),
  entry("Kv", "Web", "The browser keeps the values in IndexedDB."),
  entry("SecureStore", "Replacing expo-secure-store", "Moves its values."),
  entry("SecureStore", "", "Keep a secret."),
  entry("crosstive build", "", "Build the app for one platform.", "CLI"),
  entry("crosstive build", "Flags", "--mode release", "CLI"),
];
const hrefs = (query) => search(entries, query).map((found) => found.href);

test("a page named by the query comes before pages that mention it", () => {
  assert.equal(hrefs("crosstive build")[0], "/crosstive build");
  assert.equal(hrefs("kv")[0], "/kv");
  assert.equal(hrefs("secure store")[0], "/securestore");
  assert.equal(hrefs("securestore")[0], "/securestore");
});

test("a section is found by the page's name and its own", () => {
  assert.deepEqual(hrefs("Kv.set"), ["/kv#set"]);
});

test("every word must be present, in any case", () => {
  assert.deepEqual(hrefs("INDEXEDDB browser"), ["/kv#web"]);
  assert.deepEqual(hrefs("indexeddb platform"), []);
  assert.deepEqual(hrefs("  "), []);
});

test("a word's start is enough while typing", () => {
  assert.deepEqual(hrefs("indexe"), ["/kv#web"]);
});

test("one page cannot fill the list", () => {
  const long = Array.from({ length: 9 }, (_, index) =>
    entry("Long", `part ${index}`, "needle"),
  );
  assert.equal(search([...long, entries[0]], "needle").length, 4);
});

test("a query with pattern characters is plain text", () => {
  assert.deepEqual(hrefs("(.*["), []);
  assert.deepEqual(highlight("a+b", "a+"), [
    { text: "a", match: true },
    { text: "+b", match: false },
  ]);
});

test("an excerpt shows the words it was found by", () => {
  const text = `${"word ".repeat(60)}needle ${"tail ".repeat(60)}`;
  const shown = excerpt(text, "needle");
  assert.match(shown, /^….*needle.*…$/u);
  assert.ok(shown.length < 120);
  assert.equal(excerpt("short text", "short"), "short text");
});
