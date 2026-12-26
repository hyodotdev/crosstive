import type { Page } from "./content.mjs";

export type Sources = {
  cli: unknown;
  reference: (module: string) => string;
  spec: (module: string) => unknown;
  modules: () => string[];
  ui: () => {
    components: Record<string, { entry: string; tables: unknown[] }>;
    colors: unknown[];
  };
  example: (component: string) => string;
};
export function pageMarkdown(page: Page, sources: Sources): string;
export function cardsMarkdown(cards: unknown[], repository: string): string;
