import type { Page } from "./content.mjs";
import type { Sources } from "./generated.mjs";

export type Site = {
  name: string;
  tagline: string;
  url: string;
  repository: string;
};
/** One sidebar group; `tab` names the header tab whose sidebar shows it. */
export type NavSection = { tab: string; title: string; pages: string[] };

export const docsRoot: string;
export function readSite(root?: string): Site;
export function readNav(root?: string): NavSection[];
export function readUpdates(root?: string): unknown[];
export function readCliSchema(root?: string): unknown;
export function readPages(root?: string): Page[];
export function readReference(name: string, root?: string): string;
export function readSpec(name: string, root?: string): unknown;
export function readUi(root?: string): ReturnType<Sources["ui"]>;
export function readUiExample(component: string, root?: string): string;
export function readModuleNames(root?: string): string[];
export function readSources(root?: string): Sources;
