declare module "virtual:release-cards" {
  const cards: import("./site").ReleaseCard[];
  export default cards;
}

declare module "virtual:search-index" {
  const entries: import("../lib/search.mjs").Entry[];
  export default entries;
}
