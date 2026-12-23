import type { ComponentType } from "react";

import { platform } from "../platform";
import type { IconName, Tint } from "../ui";
import { Ads } from "./Ads";
import { AgeCheck } from "./AgeCheck";
import { Agenda } from "./Agenda";
import { AppUpdate } from "./AppUpdate";
import { Backup } from "./Backup";
import { Camera } from "./Camera";
import { ClipboardSample } from "./ClipboardSample";
import { Connection } from "./Connection";
import { DateAndTime } from "./DateAndTime";
import { DayTrip } from "./DayTrip";
import { DeskClock } from "./DeskClock";
import { DeviceInfo } from "./DeviceInfo";
import { Dictation } from "./Dictation";
import { Downloads } from "./Downloads";
import { Expenses } from "./Expenses";
import { Files } from "./Files";
import { Firebase } from "./Firebase";
import { Frosted } from "./Frosted";
import { Genuine } from "./Genuine";
import { Gallery } from "./Gallery";
import { IconChooser } from "./IconChooser";
import { PaperScanner } from "./PaperScanner";
import { QuickStart } from "./QuickStart";
import { PasskeyAccount } from "./PasskeyAccount";
import { Reader } from "./Reader";
import { RunTracker } from "./RunTracker";
import { SymbolBoard } from "./SymbolBoard";
import { Invite } from "./Invite";
import { Invoice } from "./Invoice";
import { Languages } from "./Languages";
import { Level } from "./Level";
import { NightShift } from "./NightShift";
import { Notes } from "./Notes";
import { Passwords } from "./Passwords";
import { Phrasebook } from "./Phrasebook";
import { PhotoResizer } from "./PhotoResizer";
import { Pictures } from "./Pictures";
import { Place } from "./Place";
import { Player } from "./Player";
import { PocketBrowser } from "./PocketBrowser";
import { Privacy } from "./Privacy";
import { ReadLater } from "./ReadLater";
import { RateThisApp } from "./RateThisApp";
import { ReadAloud } from "./ReadAloud";
import { Reminders } from "./Reminders";
import list from "./samples.json";
import { Scanner } from "./Scanner";
import { SignIn } from "./SignIn";
import { SmallerVideo } from "./SmallerVideo";
import { SystemScreens } from "./SystemScreens";
import { TeaMenu } from "./TeaMenu";
import { TextInPhotos } from "./TextInPhotos";
import { Ticket } from "./Ticket";
import { Touch } from "./Touch";
import { TrailGuide } from "./TrailGuide";
import { Vault } from "./Vault";
import { Viewfinder } from "./Viewfinder";
import { VoiceMemos } from "./VoiceMemos";
import { Mixtape } from "./Mixtape";
import { HealthDiary } from "./HealthDiary";
import { HeartRate } from "./HeartRate";
import { AppCheckup } from "./AppCheckup";
import { ClockCheck } from "./ClockCheck";
import { OnThisWifi } from "./OnThisWifi";
import { CallFromFriend } from "./CallFromFriend";
import { LivePhoto } from "./LivePhoto";
import { TeaShop } from "./TeaShop";
import { DrinkOrders } from "./DrinkOrders";
import { RecipeBox } from "./RecipeBox";
import { GuestWifi } from "./GuestWifi";
import { FoldingBook } from "./FoldingBook";
import { WalletPass } from "./WalletPass";
import { WakeUp } from "./WakeUp";
import { LiveUpdate } from "./LiveUpdate";
import { OrderTracker } from "./OrderTracker";
import { Sky } from "./Sky";
import { TagWriter } from "./TagWriter";
import { Tuner } from "./Tuner";
import { WaterWidget } from "./WaterWidget";
import { WebPage } from "./WebPage";
import { Writer } from "./Writer";

/** A small app inside the example, built on official modules. */
export interface Sample {
  /** Names the sample in a link, such as `crosstive-example://?sample=notes`. */
  id: string;
  title: string;
  summary: string;
  /** The heading it is listed under. */
  group: string;
  /** The modules it uses, as their packages name them. */
  modules: string[];
  icon: IconName;
  tint: Tint;
  /** Where its modules work, as Crosstive's specs name the platforms. */
  platforms: string[];
  Screen: ComponentType;
}

const screens: Record<string, ComponentType> = {
  Ads,
  AgeCheck,
  Agenda,
  AppUpdate,
  Backup,
  Camera,
  ClipboardSample,
  Connection,
  DateAndTime,
  DayTrip,
  DeskClock,
  DeviceInfo,
  Dictation,
  Downloads,
  Expenses,
  Files,
  Firebase,
  Frosted,
  Genuine,
  Gallery,
  IconChooser,
  QuickStart,
  PaperScanner,
  PasskeyAccount,
  Reader,
  RunTracker,
  SymbolBoard,
  Invite,
  Invoice,
  Languages,
  Level,
  NightShift,
  Notes,
  Passwords,
  PhotoResizer,
  Phrasebook,
  Pictures,
  Place,
  Player,
  PocketBrowser,
  Privacy,
  RateThisApp,
  ReadLater,
  ReadAloud,
  Reminders,
  Scanner,
  SignIn,
  SmallerVideo,
  SystemScreens,
  TeaMenu,
  TextInPhotos,
  Ticket,
  Touch,
  TrailGuide,
  Vault,
  Viewfinder,
  VoiceMemos,
  Mixtape,
  Tuner,
  TagWriter,
  Sky,
  HeartRate,
  HealthDiary,
  OrderTracker,
  WaterWidget,
  LiveUpdate,
  AppCheckup,
  ClockCheck,
  OnThisWifi,
  CallFromFriend,
  LivePhoto,
  TeaShop,
  DrinkOrders,
  RecipeBox,
  GuestWifi,
  FoldingBook,
  WalletPass,
  WakeUp,
  WebPage,
  Writer,
};

/** Samples under their headings, in the order of `samples.json`. */
export function groupsOf(some: Sample[]): { title: string; list: Sample[] }[] {
  const titles = [...new Set(some.map(({ group }) => group))];
  return titles.map((title) => ({
    title,
    list: some.filter(({ group }) => group === title),
  }));
}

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
