import { flushSync } from "react-dom";
import { createRoot, hydrateRoot } from "react-dom/client";

import { App } from "./App";
import { loadPage } from "./pages";
import { site } from "./site";
import "./styles.css";

const container = document.getElementById("app")!;
const route = window.location.pathname.replace(/(.)\/$/u, "$1");
const page = (await loadPage(route)) ?? (await loadPage("/404"))!;

// Hydrate when the response is this page's prerendered HTML. The dev server
// sends an empty shell, and a host with no page for the address may send
// another page's file.
if (container.dataset.route === page.meta.route) {
  hydrateRoot(container, <App page={page} />);
} else {
  document.title = `${page.meta.title} · ${site.name}`;
  container.replaceChildren();
  const root = createRoot(container);
  flushSync(() => root.render(<App page={page} />));
  // The browser looked for the address's anchor before the page was drawn.
  document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
}
