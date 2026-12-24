export type Page = {
  id: string;
  route: string;
  title: string;
  description: string;
  generated: { kind: string; argument: string }[];
  body: string;
};
export type CommandInput = {
  key: string;
  positional: boolean;
  name: string;
  type: string;
  choices: string[];
  required: boolean;
  description: string;
};
export const GENERATED_SECTIONS: Readonly<{
  api: string;
  platforms: string;
  flags: string;
  config: string;
  "exit-codes": string;
  "error-codes": string;
  findings: string;
}>;
export const UPDATES_PAGE: string;
export const PLAYGROUND_PAGE: string;
export function routeOf(id: string): string;
export function parsePage(id: string, raw: string): Page;
export function slugger(): (text: string) => string;
export function commandInputs(schema: unknown): CommandInput[];
export function usageOf(command: string, schema: unknown): string;
export function releaseTag(version: string): string;
