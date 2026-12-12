import type { ComponentType } from "react";

import { platform } from "../platform";
import type { IconName, Tint } from "../ui";
import { AppUpdate } from "./AppUpdate";
import { DeviceInfo } from "./DeviceInfo";
import { Gallery } from "./Gallery";
import { Languages } from "./Languages";
import { Notes } from "./Notes";
import { Passwords } from "./Passwords";
import { PhotoResizer } from "./PhotoResizer";
import { Place } from "./Place";
import { Privacy } from "./Privacy";
import list from "./samples.json";
import { Touch } from "./Touch";
import { Vault } from "./Vault";
import { VoiceMemos } from "./VoiceMemos";

/** A small app inside the example, built on official modules. */
export interface Sample {
  /** Names the sample in a link, such as `crosstive-example://?sample=notes`. */
  id: string;
  title: string;
  summary: string;
  /** The modules it uses, as their packages name them. */
  modules: string[];
  icon: IconName;
  tint: Tint;
  /** Where its modules work, as Crosstive's specs name the platforms. */
  platforms: string[];
  Screen: ComponentType;
}

const screens: Record<string, ComponentType> = {
  AppUpdate,
  DeviceInfo,
  Gallery,
  Languages,
  Notes,
  Passwords,
  PhotoResizer,
  Place,
  Privacy,
  Touch,
  Vault,
  VoiceMemos,
};

/** Every sample. The documentation's playground reads the same list. */
export const samples: Sample[] = list.map(
  ({ screen, icon, tint, ...rest }) => ({
    ...rest,
    icon: icon as IconName,
    tint: tint as Tint,
    Screen: screens[screen],
  }),
);

export const runsHere = (sample: Sample) => sample.platforms.includes(platform);
