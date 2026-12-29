import { useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { AppleButton } from "@crosstive/apple-authentication";
import {
  BarcodeScanner,
  BarcodeScannerView,
  type CameraFailure,
  type CameraInfo,
} from "@crosstive/barcode-scanner";
import { type DateChange, DatePickerView } from "@crosstive/date-picker";
import {
  type AdSize,
  BannerAd,
  GoogleMobileAds,
  NativeAd,
  type NativeAdContent,
} from "@crosstive/google-mobile-ads";
import { Image, type ImageFailure, type ImageLoad } from "@crosstive/image";
import {
  Video,
  type VideoHandle,
  type VideoLoad,
  type VideoPosition,
  type VideoStateChange,
} from "@crosstive/video";
import {
  Swatch,
  type SwatchHandle,
  type SwatchReport,
} from "@crosstive/fixture-swatch";

import { hasAdMobAppId } from "./adMob";
import { Checks, type Result, sleep } from "./harness";
import { pictures } from "./picture";
import { platform } from "./platform";
import { videoClip } from "./videoClip";

/** Puts what a check draws on screen. Set while a stage is mounted. */
let show: ((scene: ReactNode) => void) | null = null;

/** Where the view checks draw. The screen that runs the checks shows one. */
export function ViewStage() {
  const [scene, setScene] = useState<ReactNode>(null);
  useEffect(() => {
    show = setScene;
    return () => {
      show = null;
    };
  }, []);
  return <View style={styles.stage}>{scene}</View>;
}

/** The events one view emitted through a handler, and a way to wait for the next. */
class Reports<T = SwatchReport> {
  private readonly seen: T[] = [];
  private taken = 0;

  readonly push = (report: T) => {
    this.seen.push(report);
  };

  get count(): number {
    return this.seen.length;
  }

  /** The next event `wanted` accepts, or `null` when none comes in `ms`. */
  async next(
    ms = 2000,
    wanted: (report: T) => boolean = () => true,
  ): Promise<T | null> {
    for (let waited = 0; waited < ms; waited += 20) {
      while (this.seen.length > this.taken) {
        const report = this.seen[this.taken++];
        if (wanted(report)) {
          return report;
        }
      }
      await sleep(20);
    }
    return null;
  }
}

const SIZE = { width: 160, height: 64 };

/** A report with its size rounded: a device's pixels are not whole points. */
function rounded(report: SwatchReport | null): SwatchReport | null {
  return (
    report && {
      ...report,
      width: Math.round(report.width),
      height: Math.round(report.height),
    }
  );
}

type Draw = (scene: ReactNode) => void;

/** `Image` reports what it loaded and what it could not. */
async function runImage(draw: Draw): Promise<Result[]> {
  const checks = new Checks("Image");
  const loaded = new Reports<ImageLoad>();
  const failed = new Reports<ImageFailure>();
  const image = (source: string) => (
    <Image
      style={SIZE}
      source={source}
      onLoaded={loaded.push}
      onFailed={failed.push}
    />
  );
  const size = (load: ImageLoad | null) =>
    load && { source: load.source, width: load.width, height: load.height };

  draw(image(pictures.wide.source));
  checks.equal("a data URI loads", size(await loaded.next()), pictures.wide);
  draw(image(pictures.tall.source));
  checks.equal("a new source loads", size(await loaded.next()), pictures.tall);
  const missing = "file:///crosstive-missing/picture.png";
  draw(image(missing));
  checks.equal("a missing file fails", (await failed.next())?.source, missing);
  draw(null);
  await sleep(300);
  checks.equal("one event per source", loaded.count + failed.count, 3);
  return checks.results;
}

/** `Video` loads the clip the check script made, plays, pauses, and seeks. */
async function runVideo(draw: Draw, clip: string | null): Promise<Result[]> {
  const checks = new Checks("Video");
  if (clip === null) {
    checks.blocked("clip", "the host does not provide video");
    return checks.results;
  }
  const loaded = new Reports<VideoLoad>();
  const states = new Reports<VideoStateChange>();
  const seeked = new Reports<VideoPosition>();
  let handle: VideoHandle | null = null;
  const video = (paused: boolean) => (
    <Video
      ref={(next) => {
        handle = next;
      }}
      style={SIZE}
      source={clip}
      muted
      paused={paused}
      onLoaded={loaded.push}
      onStateChanged={states.push}
      onSeeked={seeked.push}
    />
  );
  const state = async (wanted: string) =>
    (await states.next(10_000, (change) => change.state === wanted))?.state;

  draw(video(true));
  await sleep(0);
  // Comes before the clip can play, and waits for it.
  (handle as VideoHandle | null)?.seekTo(0);
  const load = await loaded.next(10_000);
  checks.equal(
    "a clip loads",
    load && {
      ...load,
      durationMs: Math.round((load.durationMs ?? 0) / 1000) * 1000,
    },
    { durationMs: 20_000, width: 1280, height: 720, live: false },
  );
  const start = (await seeked.next(10_000))?.positionMs;
  checks.equal("a seek to the start waits for the clip", start, 0);
  draw(video(false));
  checks.equal("plays", await state("playing"), "playing");
  draw(video(true));
  checks.equal("pauses", await state("paused"), "paused");
  for (const positionMs of [12_000, 8_000, 5_000]) {
    (handle as VideoHandle | null)?.seekTo(positionMs);
  }
  const position = (await seeked.next(10_000))?.positionMs;
  checks.equal(
    "seeks to the last of several places",
    position === undefined ? null : Math.round(position / 1000),
    5,
  );
  await sleep(500);
  checks.equal("quick seeks land once", seeked.count, 2);
  draw(null);
  return checks.results;
}

/** `DatePickerView` shows the value the app passes; only the user's choice is an event. */
async function runDatePickerView(draw: Draw): Promise<Result[]> {
  const checks = new Checks("DatePickerView");
  const changes = new Reports<DateChange>();
  const picker = (value: string) => (
    <DatePickerView
      style={styles.picker}
      value={value}
      mode="date"
      onChanged={changes.push}
    />
  );
  draw(picker("2026-12-22"));
  await sleep(300);
  draw(picker("2027-01-05"));
  await sleep(300);
  checks.equal("a value the app sets is not a choice", changes.count, 0);
  draw(null);
  return checks.results;
}

/** Google's test units: a fixed-size banner and a native ad. */
const TEST_UNITS =
  platform === "android"
    ? {
        banner: "ca-app-pub-3940256099942544/6300978111",
        native: "ca-app-pub-3940256099942544/2247696110",
      }
    : {
        banner: "ca-app-pub-3940256099942544/2934735716",
        native: "ca-app-pub-3940256099942544/3986624511",
      };

/** `BannerAd` and `NativeAd` load Google's test ads once the SDK has started. */
async function runAds(draw: Draw, online: boolean): Promise<Result[]> {
  const checks = new Checks("Ads");
  if (!hasAdMobAppId || !online) {
    checks.blocked("views", "the host does not provide admob-app-id, online");
    return checks.results;
  }
  const banners = new Reports<AdSize>();
  const natives = new Reports<NativeAdContent>();
  await GoogleMobileAds.start();
  draw([
    <BannerAd
      key="banner"
      style={styles.banner}
      unitId={TEST_UNITS.banner}
      size="banner"
      onLoaded={banners.push}
    />,
    <NativeAd
      key="native"
      style={styles.native}
      unitId={TEST_UNITS.native}
      layout="small"
      onLoaded={natives.push}
    />,
  ]);
  const banner = await banners.next(20_000);
  checks.equal("a test banner loads", banner, { width: 320, height: 50 });
  const native = await natives.next(20_000);
  checks.equal("a test native ad loads", typeof native?.headline, "string");
  draw(null);
  return checks.results;
}

/** Apple draws its button in every look without reporting a press. */
async function runAppleButton(draw: Draw): Promise<Result[]> {
  const checks = new Checks("AppleButton");
  let presses = 0;
  const press = () => {
    presses += 1;
  };
  let height = 0;
  draw(
    <View
      onLayout={({ nativeEvent }) => {
        height = nativeEvent.layout.height;
      }}
    >
      <AppleButton style={SIZE} onPressed={press} />
      <AppleButton
        style={SIZE}
        title="continue"
        color="white-outline"
        cornerRadius={12}
        onPressed={press}
      />
    </View>,
  );
  await sleep(200);
  checks.equal("fills its style", Math.round(height), 2 * SIZE.height);
  checks.equal("no press by itself", presses, 0);
  draw(null);
  return checks.results;
}

/** The scanner starts its camera, or says why it cannot. */
async function runBarcodeScannerView(draw: Draw): Promise<Result[]> {
  const checks = new Checks("BarcodeScannerView");
  const answers = new Reports<CameraInfo | CameraFailure>();
  draw(
    <BarcodeScannerView
      style={styles.scanner}
      onStarted={answers.push}
      onFailed={answers.push}
    />,
  );
  const answer = await answers.next(10_000);
  const outcome =
    answer === null ? "silent" : "reason" in answer ? answer.reason : "started";
  // The checks ask for no camera, so a device may refuse it, also one that has none.
  const expected = [
    "permission-denied",
    (await BarcodeScanner.isAvailable()) ? "started" : "unavailable",
  ];
  checks.equal(
    "starts, or says why not",
    expected.includes(outcome) ? "answered" : outcome,
    "answered",
  );
  draw(null);
  return checks.results;
}

/** Checks the views of the modules, then the view of the generator fixture. */
export async function runViewFixtures(provides: string[]): Promise<Result[]> {
  const draw = show;
  if (draw === null) {
    const checks = new Checks("Swatch");
    checks.equal("stage", "not mounted", "mounted");
    return checks.results;
  }
  return [
    ...(await runImage(draw)),
    ...(await runVideo(draw, provides.includes("video") ? videoClip() : null)),
    // Apple TV has no date picker and no camera.
    ...(platform === "tvos"
      ? []
      : [
          ...(await runDatePickerView(draw)),
          ...(await runBarcodeScannerView(draw)),
        ]),
    // Ads are for iOS and Android.
    ...(platform === "ios" || platform === "android"
      ? await runAds(draw, provides.includes("online"))
      : []),
    // Apple's button is for Apple's systems.
    ...(platform === "ios" || platform === "tvos"
      ? await runAppleButton(draw)
      : []),
    ...(await runSwatch(draw)),
  ];
}

/**
 * Checks the view of the generator fixture: props, a command, and an event
 * cross to the native view and back, for each view by itself.
 */
async function runSwatch(draw: Draw): Promise<Result[]> {
  const checks = new Checks("Swatch");

  const first = new Reports();
  let starts = 0;
  let handle: SwatchHandle | null = null;
  let started = false;
  const one = (label: string, note?: string) => (
    <Swatch
      key="one"
      // The first flash is called before the native view exists.
      ref={(next) => {
        if (!started) {
          next?.flash(2);
          started = true;
        }
        handle = next;
      }}
      style={SIZE}
      label={label}
      cornerRadius={8}
      note={note}
      tone={note === undefined ? "warm" : "cool"}
      onStarted={() => {
        starts += 1;
      }}
      onFlashed={first.push}
    />
  );
  draw([one("first")]);
  checks.equal("props, command, and event", rounded(await first.next()), {
    props: { label: "first", cornerRadius: 8, note: null, tone: "warm" },
    times: 2,
    ...SIZE,
  });

  draw([one("second", "noted")]);
  await sleep(50);
  (handle as SwatchHandle | null)?.flash(1);
  checks.equal("changed props", rounded(await first.next()), {
    props: { label: "second", cornerRadius: 8, note: "noted", tone: "cool" },
    times: 1,
    ...SIZE,
  });
  checks.equal("an event without a value", starts, 2);

  const second = new Reports();
  let other: SwatchHandle | null = null;
  let width = 0;
  draw([
    one("second", "noted"),
    <Swatch
      key="other"
      ref={(next) => {
        other = next;
      }}
      style={styles.wide}
      onLayout={({ nativeEvent }) => {
        width = Math.round(nativeEvent.layout.width);
      }}
      label="other"
      cornerRadius={0}
      tone="warm"
      onFlashed={second.push}
    />,
  ]);
  await sleep(50);
  (other as SwatchHandle | null)?.flash(3);
  const report = rounded(await second.next());
  checks.equal("second view", report && { ...report, width: 0 }, {
    props: { label: "other", cornerRadius: 0, note: null, tone: "warm" },
    times: 3,
    width: 0,
    height: 40,
  });
  // What the first view leaves of the row, which depends on the screen.
  checks.equal("second view fills its style", report?.width, width);
  checks.equal("events stay with their view", first.count, 2);

  const gone = [handle, other] as (SwatchHandle | null)[];
  draw(null);
  await sleep(50);
  gone.forEach((each) => each?.flash(1));
  await sleep(300);
  checks.equal("removed views are silent", first.count + second.count, 3);

  // Stays on the stage: its square box shows the corners the style clips it to.
  const clipped = new Reports();
  let last: SwatchHandle | null = null;
  draw(
    <Swatch
      ref={(next) => {
        last = next;
      }}
      style={styles.clipped}
      label="clipped"
      cornerRadius={0}
      tone="cool"
      onFlashed={clipped.push}
    />,
  );
  await sleep(50);
  (last as SwatchHandle | null)?.flash(1);
  checks.equal("clipped view fills its style", rounded(await clipped.next()), {
    props: { label: "clipped", cornerRadius: 0, note: null, tone: "cool" },
    times: 1,
    ...SIZE,
  });
  return checks.results;
}

const styles = StyleSheet.create({
  stage: { flexDirection: "row", flexWrap: "wrap", gap: 8, minHeight: 64 },
  banner: { width: 320, height: 50 },
  native: { width: 320, height: 120 },
  wide: { flex: 1, height: 40 },
  clipped: { ...SIZE, borderRadius: 28, borderTopLeftRadius: 0 },
  picker: { width: 320, height: 216 },
  scanner: { width: 160, height: 160 },
});
