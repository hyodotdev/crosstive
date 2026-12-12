// The example app's samples, from the list the app itself reads.

import { useEffect, useState } from "react";

import list from "../../../apps/example/src/samples/samples.json";
import { PLATFORMS } from "../lib/platforms.mjs";

export type Sample = (typeof list)[number];
export const samples: Sample[] = list;

/** The samples that run in a browser, then the ones that need a device. */
export const inBrowser = list.filter(({ platforms }) =>
  platforms.includes("web"),
);
export const onDevice = list.filter(
  ({ platforms }) => !platforms.includes("web"),
);

/** `["android", "ios"]` → `iOS and Android`, in the site's order. */
export const platformNames = (platforms: string[]) =>
  new Intl.ListFormat("en").format(
    Object.entries(PLATFORMS)
      .filter(([id]) => platforms.includes(id))
      .map(([, name]) => name),
  );

const sources = import.meta.glob<string>(
  "../../../apps/example/src/samples/*.tsx",
  { query: "?code", import: "default" },
);

/** The sample's source file as a code block. */
export const sourceOf = (sample: Sample) =>
  sources[`../../../apps/example/src/samples/${sample.screen}.tsx`]();

/** The sample the address names after `#`; the first one without it. */
export function useSample(): Sample {
  const [sample, setSample] = useState(inBrowser[0]);
  useEffect(() => {
    const read = () => {
      const id = window.location.hash.slice(1);
      setSample(samples.find((one) => one.id === id) ?? inBrowser[0]);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  return sample;
}
