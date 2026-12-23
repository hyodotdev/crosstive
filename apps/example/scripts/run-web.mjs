// Serves web/dist/, opens it in headless Chromium with the checks requested, and
// prints the app's log lines. Exits 1 unless every check passed.
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { spawnSync } from "node:child_process";
import { chromium } from "playwright";

const WEB = new URL("../web/dist/", import.meta.url).pathname;
const TYPES = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".wasm": "application/wasm",
};
/** What this script arranges for the conformance cases that need it. */
const provides = [
  "run",
  "battery-changes",
  "microphone",
  "recording-interruption",
  "location",
  "camera-allowed",
];
const TIMEOUT_MS = 180_000;

const server = createServer(async (request, response) => {
  const path = decodeURIComponent(new URL(request.url, "http://host").pathname);
  const file = join(WEB, normalize(path === "/" ? "/index.html" : path));
  try {
    const body = await readFile(file);
    response.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
    });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

// `microphone`, `camera-allowed`: fake devices, allowed without a prompt.
// Playback starts without a user gesture, as it does after a tap.
const browser = await chromium.launch({
  args: [
    "--use-fake-device-for-media-stream",
    "--use-fake-ui-for-media-stream",
    "--autoplay-policy=no-user-gesture-required",
  ],
});
const permissions = ["microphone", "camera", "geolocation"];
const place = { latitude: 37.5665, longitude: 126.978 };
// `location`: a place, allowed without a prompt.
const context = await browser.newContext({ permissions, geolocation: place });
// Chromium tells a faked place once, until it is set again, which first fails a request that waits.
const moving = setInterval(() => void context.setGeolocation(place), 1000);
const page = await context.newPage();
await page.addInitScript(() => {
  const { geolocation } = navigator;
  const ask = geolocation.getCurrentPosition.bind(geolocation);
  geolocation.getCurrentPosition = (found, failed, options) =>
    ask(
      found,
      (error) =>
        error.code === error.POSITION_UNAVAILABLE
          ? ask(found, failed, options)
          : failed(error),
      options,
    );
});
// `battery-changes`: the reported level moves while the checks run.
await page.addInitScript(() => {
  const battery = Object.assign(new EventTarget(), {
    level: 0.41,
    charging: false,
  });
  setInterval(() => {
    battery.level = battery.level === 0.41 ? 0.42 : 0.41;
    battery.dispatchEvent(new Event("levelchange"));
  }, 1000);
  navigator.getBattery = async () => battery;
});

const lines = [];
const finished = new Promise((resolve) => {
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith("CrosstiveExample ")) {
      // `recording-interruption`: the permission is gone for a moment.
      if (/^CrosstiveExample RUN .*Audio .*interrupt/.test(text)) {
        setTimeout(async () => {
          await context.clearPermissions();
          await context.grantPermissions(permissions);
        }, 2000);
      }
      lines.push(text);
      if (/^CrosstiveExample (DONE|CRASH)/.test(text)) {
        resolve();
      }
    }
  });
  page.on("pageerror", (error) => {
    lines.push(`CrosstiveExample CRASH ${error.message}`);
    resolve();
  });
});
const { port } = server.address();
// `online`: this machine reaches the site the cases load from.
const site = "https://crosstive.hyo.dev/platforms.webp";
if (
  await fetch(site, { method: "HEAD" }).then(
    (r) => r.ok,
    () => false,
  )
) {
  provides.push("online");
}
// A page of this origin that is not the app answers what the browser has.
await page.goto(`http://127.0.0.1:${port}/probe`);
// `page-without-interaction`: nothing taps the page until the checks end, so
// the browser reads no text aloud and `speech-engine` stays unmet.
provides.push("page-without-interaction");
// `screen-wake-lock`: the browser grants one.
const grantsWakeLock = () =>
  navigator.wakeLock.request("screen").then(
    (lock) => lock.release().then(() => true),
    () => false,
  );
if (await page.evaluate(grantsWakeLock)) {
  provides.push("screen-wake-lock");
}
// `translator`: this Chromium has one, which not every build does.
const translates = () =>
  Promise.race([
    globalThis.Translator?.availability({
      sourceLanguage: "en",
      targetLanguage: "ko",
    }),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]);
if (await page.evaluate(translates)) {
  provides.push("translator");
}
await page.goto(`http://127.0.0.1:${port}/?crosstiveChecks=${provides}`);
await Promise.race([
  finished,
  new Promise((resolve) => setTimeout(resolve, TIMEOUT_MS)),
]);
// Kv keeps what the app stored across a reload: the showcase counts launches.
const launches = async () =>
  Number((await page.getByText(/^Launches \d+$/).textContent()).split(" ")[1]);
await page.goto(`http://127.0.0.1:${port}/`);
const before = await launches();
await page.reload();
const after = await launches();
lines.push(
  `CrosstiveExample ${after === before + 1 ? "PASS" : "FAIL"} reload keeps Kv values: launches ${before}, then ${after}`,
);

/** Runs one check that needs the page itself, and logs it like the app's own. */
async function check(name, run) {
  let problem;
  try {
    problem = await run();
  } catch (error) {
    problem = error.message.split("\n")[0];
  }
  lines.push(
    `CrosstiveExample ${problem ? "FAIL" : "PASS"} ${name}${problem ? `: ${problem}` : ""}`,
  );
}

// The tab opened last has the app's files; the first takes them back.
await check("a second tab runs the app too", async () => {
  const second = await context.newPage();
  second.on("pageerror", (error) =>
    lines.push(`CrosstiveExample FAIL second tab: ${error.message}`),
  );
  await second.goto(`http://127.0.0.1:${port}/`);
  const there = Number(
    (await second.getByText(/^Launches \d+$/).textContent()).split(" ")[1],
  );
  await second.close();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByText(`Launches ${there + 1}`).waitFor({ timeout: 10_000 });
  return there === after + 1 ? null : `launches ${after}, then ${there}`;
});

// A browser opens its picker only after a real click.
const photo = new URL("../assets/icon.png", import.meta.url).pathname;
const choose = async (button) => {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByText(button, { exact: true }).click(),
  ]);
  return chooser;
};
await check("pick and resize a photo", async () => {
  await page.goto(`http://127.0.0.1:${port}/?sample=photo-resizer`);
  await (await choose("Pick a photo")).setFiles(photo);
  await page.getByText("640 × 640").waitFor({ timeout: 10_000 });
});
await check("crop a photo", async () => {
  await (await choose("Pick a square")).setFiles(photo);
  await page.getByLabel("Zoom").fill("2");
  await page.getByLabel("Crop", { exact: true }).last().click();
  await page.getByText("512 × 512").first().waitFor({ timeout: 10_000 });
});
await check("give up on a crop", async () => {
  await (await choose("Pick a square")).setFiles(photo);
  await page.getByLabel("Cancel").click();
  await page.getByLabel("Zoom").waitFor({ state: "detached", timeout: 5000 });
});
clearInterval(moving);
const device = `Chromium ${browser.version()} (headless)`;
await browser.close();
server.close();

const log = lines.join("\n");
console.log(log);
if (process.env.CROSSTIVE_REPORT_DIR) {
  const report = spawnSync(
    "node",
    [
      "../../packages/conformance/scripts/report.mjs",
      "--platform",
      "web",
      "--device",
      device,
    ],
    { input: log, encoding: "utf8" },
  );
  await writeFile(
    join(process.env.CROSSTIVE_REPORT_DIR, "conformance-web.json"),
    report.stdout,
  );
}
const passed =
  /^CrosstiveExample DONE/m.test(log) && !/^CrosstiveExample FAIL/m.test(log);
// `process.exit` would cut off a log that a pipe has not taken yet.
process.exitCode = passed ? 0 : 1;
