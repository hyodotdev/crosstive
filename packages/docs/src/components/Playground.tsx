import { useEffect, useRef, useState } from "react";

import { metaOf } from "../pages";
import {
  groupsOf,
  inBrowser,
  onDevice,
  platformNames,
  sourceOf,
  useSample,
  type Sample,
} from "../samples";
import { site } from "../site";
import { Icon } from "./Icon";

/** Where `scripts/example.mjs` puts the app's web build. */
const APP = "/example/index.html";
const appOf = (sample: Sample) => `${APP}?sample=${sample.id}`;

/** The samples as a menu, for a screen that shows no sidebar. */
function Picker({ current }: { current: Sample }) {
  const options = (title: string, list: Sample[]) => (
    <optgroup key={title} label={title}>
      {list.map(({ id, title: name }) => (
        <option key={id} value={id}>
          {name}
        </option>
      ))}
    </optgroup>
  );
  return (
    <label className="picker">
      <span>Sample</span>
      <select
        value={current.id}
        onChange={({ target }) => {
          window.location.hash = target.value;
        }}
      >
        {groupsOf(inBrowser).map(({ title, list }) => options(title, list))}
        {options("Needs a device", onDevice)}
      </select>
    </label>
  );
}

/** What the samples may ask the browser for inside the frame. */
const ALLOWED = [
  "autoplay",
  "camera",
  "clipboard-read",
  "clipboard-write",
  "fullscreen",
  "geolocation",
  "microphone",
  "picture-in-picture",
  "screen-wake-lock",
  "web-share",
].join("; ");

/**
 * The app in a phone's frame. It loads once; after that it and the page tell
 * each other which sample to show, so the app can move between them.
 */
function Phone({ sample }: { sample: Sample }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const wanted = useRef(sample.id);
  /** The sample the app has open, by its own report. */
  const shown = useRef<string | null>(null);
  const [ready, setReady] = useState(false);

  const ask = () => {
    if (shown.current !== wanted.current) {
      frame.current!.contentWindow!.postMessage(
        { open: wanted.current },
        window.location.origin,
      );
    }
  };

  useEffect(() => {
    const app = frame.current!.contentWindow!;
    let started = false;
    const onMessage = (event: MessageEvent) => {
      if (event.source !== app) return;
      shown.current = event.data.sample;
      if (!started) {
        // The page may have turned to another sample while the app loaded.
        started = true;
        setReady(true);
        ask();
        // The app loads again when another tab had its files.
        app.addEventListener("pagehide", () => {
          started = false;
          setReady(false);
        });
      } else if (shown.current !== null) {
        // The app's menu has no source to show, so the last sample stays.
        window.location.replace(`#${shown.current}`);
      }
    };
    /** A click on the sample the page already shows, with the menu open. */
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.("a");
      if (link?.hash === `#${wanted.current}`) ask();
    };
    window.addEventListener("message", onMessage);
    document.addEventListener("click", onClick);
    // `replace` keeps the Back button for the page itself.
    app.location.replace(APP);
    return () => {
      window.removeEventListener("message", onMessage);
      document.removeEventListener("click", onClick);
    };
  }, []);

  useEffect(() => {
    wanted.current = sample.id;
    if (ready) ask();
  }, [sample]);

  return (
    <div className="phone">
      <div className="screen" data-ready={ready || undefined}>
        <iframe ref={frame} title="The example app" allow={ALLOWED} />
        <div className="splash" aria-hidden={ready}>
          <img src="/favicon.svg" alt="" width="72" height="72" />
          <span role="status">{ready ? "" : "Starting the app"}</span>
        </div>
      </div>
    </div>
  );
}

/** The sample to describe, with its source: the last one until the next has loaded. */
function useDescribed(sample: Sample) {
  const [described, setDescribed] = useState({ sample, source: "" });
  useEffect(() => {
    let current = true;
    sourceOf(sample).then(
      (source) => current && setDescribed({ sample, source }),
    );
    return () => {
      current = false;
    };
  }, [sample]);
  return described;
}

/** The example app, running, beside the source of the sample it shows. */
export function Playground() {
  const picked = useSample();
  const { sample, source } = useDescribed(picked);
  const runs = inBrowser.includes(sample);
  return (
    <div className="playground">
      <Picker current={picked} />
      <Phone sample={picked} />
      {/* A new element for each sample, so it fades in. */}
      <div className="sample" key={sample.id}>
        <h2>{sample.title}</h2>
        <p>{sample.summary}</p>
        {!runs && (
          <p className="needs-device">
            Runs on {platformNames(sample.platforms)}, not in a browser. Its
            code is the same either way.
          </p>
        )}
        <p className="card-links">
          {sample.modules.map((module) => (
            <a key={module} href={metaOf(`modules/${module}`).route}>
              <Icon name="package" />
              {`@crosstive/${module}`}
            </a>
          ))}
          <a href={appOf(sample)} target="_blank" rel="noreferrer">
            <Icon name="browser" />
            Open in a tab
          </a>
          <a
            href={`${site.repository}/blob/main/apps/example/src/samples/${sample.screen}.tsx`}
          >
            <Icon name="github" />
            View on GitHub
          </a>
        </p>
        <div className="source" dangerouslySetInnerHTML={{ __html: source }} />
      </div>
    </div>
  );
}
