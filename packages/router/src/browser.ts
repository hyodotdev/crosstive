// The parts of a web page the router reads. An app's TypeScript config has no
// DOM types, and it compiles these files.

type Browser = {
  location: { pathname: string };
  document: {
    title: string;
    querySelector(selector: string): { content?: string } | null;
  };
};

/** The page. Only on the web, and not while a server renders it. */
export const browser = globalThis as unknown as Browser;
