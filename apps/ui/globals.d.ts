interface NodeRequire {
  /** Every module of a folder, which Metro finds at build time. */
  context(
    directory: string,
    subdirectories: boolean,
    filter: RegExp,
  ): {
    (id: string): { default: import("react").ComponentType };
    keys(): string[];
  };
}
