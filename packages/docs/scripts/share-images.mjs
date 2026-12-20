// Draws the picture a chat or a social network shows beside a link: the app on
// three screens for the first page, and the page's own title for every other.

import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import satori from "satori";
import sharp from "sharp";

import { docsRoot } from "../lib/content-files.mjs";

/** The size the networks ask for; `entry-server.tsx` names it in the tags. */
const WIDTH = 1200;
const HEIGHT = 630;

// The dark colors of styles.css.
const PAPER = "#131210";
const INK = "#ebe7df";
const MUTED = "#a39d94";
const LINE = "#3a352f";
const ACCENT = "#f08a4b";
const BRAND = "linear-gradient(135deg, #d0581f, #8c2d08)";

const { resolve } = createRequire(import.meta.url);
const font = (family, name, weight) => ({
  name: family,
  weight,
  data: fs.readFileSync(
    resolve(`@fontsource/${name}/files/${name}-latin-${weight}-normal.woff`),
  ),
});
const fonts = [
  font("Inter", "inter", 500),
  font("Inter", "inter", 800),
  font("Mono", "jetbrains-mono", 700),
];

const read = (file) => fs.readFileSync(path.join(docsRoot, "public", file));
const dataUri = (type, data) =>
  `data:${type};base64,${data.toString("base64")}`;
const logo = dataUri("image/svg+xml", read("favicon.svg"));
const devices = dataUri(
  "image/png",
  await sharp(read("devices.webp")).png().toBuffer(),
);

/** An element as satori takes it, which lays out only flex boxes. */
const box = (style, ...children) => ({
  type: "div",
  props: { style: { display: "flex", ...style }, children },
});
const image = (src, width, height, style) => ({
  type: "img",
  props: { src, width, height, style },
});

const wordmark = (name) =>
  box(
    { alignItems: "center", gap: 18 },
    image(logo, 56, 56),
    box({ fontFamily: "Mono", fontSize: 38 }, name.toLowerCase()),
  );

/** Keeps `Apple TV` on one line. */
const unbroken = (text) => text.replaceAll("Apple TV", "Apple\u00a0TV");

const heading = (text, size) =>
  box(
    {
      fontWeight: 800,
      fontSize: size,
      lineHeight: 1.08,
      letterSpacing: "-0.035em",
      textWrap: "balance",
    },
    unbroken(text),
  );

const frame = (style, ...children) =>
  box(
    {
      position: "relative",
      flexDirection: "column",
      justifyContent: "space-between",
      width: WIDTH,
      height: HEIGHT,
      boxSizing: "border-box",
      padding: "60px 72px",
      color: INK,
      fontFamily: "Inter",
      fontWeight: 500,
      ...style,
    },
    ...children,
  );

function homeCard(site) {
  return frame(
    { backgroundImage: BRAND, color: "#fff" },
    image(devices, 826, 560, { position: "absolute", left: 535, top: 70 }),
    wordmark(site.name),
    box({ width: 480 }, heading(site.tagline, 52)),
    box({ fontSize: 28, opacity: 0.85 }, new URL(site.url).host),
  );
}

/** The logo's two strokes, large and running off the corner. */
const mark = dataUri(
  "image/svg+xml",
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="160 136 192 240"><linearGradient id="g" x2="1" y2="1"><stop stop-color="#d0581f"/><stop offset="1" stop-color="#8c2d08"/></linearGradient><g fill="url(#g)"><path opacity=".55" d="M160 136h80l112 240h-80z"/><path d="M272 136h80L240 376h-80z"/></g></svg>`,
  ),
);

function pageCard(site, { title, description, label, platforms }) {
  return frame(
    {
      backgroundColor: PAPER,
      backgroundImage:
        "radial-gradient(circle at 100% 0%, #4a1d0a 0%, rgba(19, 18, 16, 0) 55%)",
    },
    image(mark, 528, 660, { position: "absolute", left: 840, top: 130 }),
    wordmark(site.name),
    box(
      { flexDirection: "column", gap: 22, width: 780 },
      // A tab's own page has the tab's name as its title.
      label !== title && box({ color: ACCENT, fontSize: 28 }, label),
      // A title that fits one line is drawn large.
      heading(title, title.length > 18 ? 64 : 84),
      box(
        { color: MUTED, fontSize: 30, lineHeight: 1.4, lineClamp: 3 },
        unbroken(description),
      ),
    ),
    platforms.length > 0
      ? box(
          { gap: 12 },
          ...platforms.map((name) =>
            box(
              {
                padding: "8px 20px",
                border: `2px solid ${LINE}`,
                borderRadius: 999,
                backgroundColor: PAPER,
                fontSize: 24,
              },
              name,
            ),
          ),
        )
      : box({ color: MUTED, fontSize: 26 }, new URL(site.url).host),
  );
}

/** The icon a phone gives a saved page or a link. It rounds the corners itself. */
export const touchIcon = () =>
  sharp(Buffer.from(read("favicon.svg").toString().replace(' rx="112"', "")))
    .resize(180)
    .png()
    .toBuffer();

/** The picture for one page, as PNG. `page` is `null` for the first page. */
export async function shareImage(site, page) {
  const card = page ? pageCard(site, page) : homeCard(site);
  const svg = await satori(card, { width: WIDTH, height: HEIGHT, fonts });
  return sharp(Buffer.from(svg)).png().toBuffer();
}
