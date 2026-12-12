// Renders the app's pages to HTML, for `web.output` `static` and `server`.
// The web entry hands it the app; `bin/render-web.mjs` and the server call it.

import { ServerContainer } from "@react-navigation/native";
import { createRef, type ComponentRef, type ReactElement } from "react";
import { prerender } from "react-dom/static.browser";

import { ServerPageContext, type ServerPage } from "./context";
import { hrefPath, stateFromPath } from "./routes";
import { NOT_FOUND, routeFiles } from "./tree";

/** What `AppRegistry.getApplication` of React Native for Web returns. */
type Application = {
  element: ReactElement;
  getStyleElement(): ReactElement<{
    id: string;
    dangerouslySetInnerHTML: { __html: string };
  }>;
};

export type RenderedPage = {
  /** 404 when no file answers the URL. */
  status: 200 | 404;
  html: string;
  /** Where the page sends the visitor, when its screen is a `<Redirect>`. */
  redirect?: string;
};

export type WebServer = {
  /** The page at `url`, a path with its query, in the HTML file `template`. */
  render(url: string, template: string): Promise<RenderedPage>;
  /** Every path a static build renders. */
  paths(template: string): Promise<string[]>;
  /** Answers a request for a page. */
  fetch(request: Request, template: string): Promise<Response>;
};

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const ROOT = '<div id="root"';

/** Puts `html` in place of the one `marker` of the app's page. */
function fill(template: string, marker: string | RegExp, html: string): string {
  const filled = template.replace(marker, () => html);
  if (filled === template && html !== marker) {
    throw new Error(`web/index.html has no ${marker}.`);
  }
  return filled;
}

export function createWebServer(application: () => Application): WebServer {
  async function renderPage(url: string, template: string) {
    const page: ServerPage = { url };
    const { element, getStyleElement } = application();
    const { pathname, search } = new URL(url, "http://localhost");
    const container = createRef<ComponentRef<typeof ServerContainer>>();
    const { prelude } = await prerender(
      // The client draws the page anew when its URL is not `data-url`.
      <div id="root" data-url={url}>
        <ServerPageContext.Provider value={page}>
          <ServerContainer ref={container} location={{ pathname, search }}>
            {element}
          </ServerContainer>
        </ServerPageContext.Provider>
      </div>,
      // Larger pages would otherwise arrive in parts a script puts together.
      { progressiveChunkSize: Number.MAX_SAFE_INTEGER },
    );
    const rendered = await new Response(prelude).text();
    // React writes the tags for the document's head before the first element.
    const start = rendered.indexOf(ROOT);
    const options = container.current?.getCurrentOptions() as
      { title?: string } | undefined;
    const title = page.title ?? options?.title;
    const style = getStyleElement().props;
    const head = `${rendered.slice(0, start)}<style id="${style.id}">${style.dangerouslySetInnerHTML.__html}</style>`;
    let html = fill(template, "</head>", `${head}</head>`);
    html = fill(html, `${ROOT}></div>`, rendered.slice(start));
    if (title !== undefined) {
      html = fill(
        html,
        /<title>.*?<\/title>/s,
        `<title>${escapeHtml(title)}</title>`,
      );
    }
    return { page, html };
  }

  async function render(url: string, template: string): Promise<RenderedPage> {
    const { page, html } = await renderPage(url, template);
    const state = page.routes && stateFromPath(url, page.routes.config);
    const found = !page.routes || (state && leaf(state) !== NOT_FOUND);
    return { status: found ? 200 : 404, html, redirect: page.redirect };
  }

  return {
    render,

    async paths(template) {
      const { page } = await renderPage("/", template);
      if (!page.routes) return ["/"];
      const { files, nodes } = page.routes;
      const paths: string[] = [];
      for (const [pathname, file] of routeFiles(nodes.get("")!)) {
        if (!pathname.includes("[")) {
          paths.push(pathname);
          continue;
        }
        const { generateStaticParams } = files(file) as {
          generateStaticParams?: () => Promise<Record<string, string>[]>;
        };
        for (const params of (await generateStaticParams?.()) ?? []) {
          paths.push(hrefPath({ pathname, params }));
        }
      }
      return paths;
    },

    async fetch(request, template) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response(null, {
          status: 405,
          headers: { allow: "GET, HEAD" },
        });
      }
      const { pathname, search } = new URL(request.url);
      try {
        decodeURIComponent(pathname);
      } catch {
        return new Response(null, { status: 400 });
      }
      const page = await render(pathname + search, template);
      if (page.redirect) {
        // `//host` and `/\host` would leave the site.
        const location = page.redirect.replace(/^[/\\]+/, "/");
        return new Response(null, { status: 302, headers: { location } });
      }
      return new Response(request.method === "HEAD" ? null : page.html, {
        status: page.status,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    },
  };
}

type State = { index?: number; routes: { name: string; state?: State }[] };

/** Name of the screen in front. */
function leaf(state: State): string | undefined {
  const route = state.routes[state.index ?? state.routes.length - 1];
  return route?.state ? leaf(route.state) : route?.name;
}
