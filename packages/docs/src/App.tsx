import { useEffect, useRef, useState } from "react";

import { PLAYGROUND_PAGE, UPDATES_PAGE } from "../lib/content.mjs";
import { Home } from "./components/Home";
import { Icon } from "./components/Icon";
import { OnThisPage } from "./components/OnThisPage";
import { onCodeClick } from "./code";
import { PageActions } from "./components/PageActions";
import { Platforms } from "./components/Platforms";
import { Playground } from "./components/Playground";
import { ReleaseCards } from "./components/ReleaseCards";
import { Search } from "./components/Search";
import { Sidebar } from "./components/Sidebar";
import { ThemeButton } from "./components/ThemeButton";
import { TryIt } from "./components/TryIt";
import { UiExample } from "./components/UiExample";
import { ordered, routeOf, type Heading, type LoadedPage } from "./pages";
import { cards, sectionOf, sections, site, tabs, unreleased } from "./site";

/** Where the pages of the modules are, as their ids name it. */
const MODULES = "modules/";

/** The page a tab opens; the first tab opens the home page. */
const homeOf = (tab: string) =>
  tab === tabs[0]
    ? "/"
    : routeOf(sections.find((section) => section.tab === tab)!.pages[0]);

const cardHeadings: Heading[] = cards.map(({ id, version, title }) => ({
  id,
  text: `${version}: ${title}`,
  depth: 2,
}));

function Tabs({ current }: { current: string }) {
  return (
    <nav className="tabs" aria-label="Sections">
      {tabs.map((tab) => (
        <a
          key={tab}
          href={homeOf(tab)}
          aria-current={tab === current ? "true" : undefined}
        >
          {tab}
        </a>
      ))}
    </nav>
  );
}

function Breadcrumb({ id }: { id: string }) {
  const section = sectionOf(id);
  if (!section) return null;
  return (
    <nav className="breadcrumb" aria-label="Breadcrumb">
      <a href={homeOf(section.tab)}>{section.tab}</a>
      {section.title !== section.tab && (
        <>
          <Icon name="next" />
          <span>{section.title}</span>
        </>
      )}
    </nav>
  );
}

function Neighbors({ current }: { current: string }) {
  const index = ordered.findIndex((page) => page.route === current);
  const previous = ordered[index - 1];
  const next = ordered[index + 1];
  return (
    <nav className="neighbors" aria-label="Previous and next page">
      {previous && (
        <a href={previous.route} rel="prev">
          <span>
            <Icon name="back" />
            Previous
          </span>
          {previous.title}
        </a>
      )}
      {next && (
        <a href={next.route} rel="next">
          <span>
            Next
            <Icon name="next" />
          </span>
          {next.title}
        </a>
      )}
    </nav>
  );
}

/**
 * The menu of a narrow screen: the sidebar, which slides in over the page.
 * While it is open it holds the keyboard: Tab stays inside and Escape closes.
 */
function useMenu() {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLAnchorElement>(null);
  const drawer = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const root = drawer.current!;
    const stops = () =>
      [...root.querySelectorAll<HTMLElement>("a[href], button")].filter(
        (element) => element.getClientRects().length > 0,
      );
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") return setOpen(false);
      if (event.key !== "Tab") return;
      const all = stops();
      const edge = event.shiftKey ? all[0] : all[all.length - 1];
      if (
        document.activeElement !== edge &&
        root.contains(document.activeElement)
      )
        return;
      event.preventDefault();
      (event.shiftKey ? all[all.length - 1] : all[0])?.focus();
    };
    document.addEventListener("keydown", onKey);
    // The page behind the menu stays where it was.
    document.documentElement.classList.add("menu-open");
    stops()[0]?.focus();
    const link = opener.current;
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("menu-open");
      link?.focus();
    };
  }, [open]);
  return { open, setOpen, opener, drawer };
}

export function App({ page }: { page: LoadedPage }) {
  const { meta } = page;
  /** False for the not-found page, which stands in for any address. */
  const listed = ordered.includes(meta);
  const tab = sectionOf(meta.id)?.tab ?? tabs[0];
  const menu = useMenu();
  const updates = meta.id === UPDATES_PAGE;
  const home = meta.route === "/";
  const playground = meta.id === PLAYGROUND_PAGE;
  const component = meta.generated.find(({ kind }) => kind === "ui")?.argument;
  return (
    <>
      <a className="skip" href="#content">
        Skip to content
      </a>
      <header className="top">
        <a className="wordmark" href="/">
          {site.name.toLowerCase()}
        </a>
        <Tabs current={tab} />
        <div className="tools">
          <Search />
          <ThemeButton />
          <a className="icon-button" href={site.repository} aria-label="GitHub">
            <Icon name="github" />
          </a>
          <a
            ref={menu.opener}
            className="icon-button menu-link"
            href="#menu"
            role="button"
            aria-label="Menu"
            aria-expanded={menu.open}
            aria-controls="menu"
            onClick={(event) => {
              event.preventDefault();
              menu.setOpen(true);
            }}
          >
            <Icon name="menu" />
          </a>
        </div>
      </header>
      {unreleased && (
        <p className="notice" role="note">
          Pre-release: no package is published yet, so install commands on this
          site do not work until the first release.
        </p>
      )}
      <div
        className="frame"
        data-page={home ? "home" : playground ? "playground" : undefined}
      >
        <main id="content" onClick={onCodeClick}>
          <div className="page">
            {home ? (
              <Home page={page} />
            ) : (
              <>
                <Breadcrumb id={meta.id} />
                <h1>{meta.title}</h1>
                <p className="lead">{meta.description}</p>
                {meta.platforms && <Platforms support={meta.platforms} />}
                {meta.platforms && (
                  <TryIt
                    module={meta.id.slice(MODULES.length)}
                    support={meta.platforms}
                  />
                )}
                {component && <UiExample component={component} />}
                {playground ? (
                  <Playground />
                ) : (
                  listed && <PageActions meta={meta} tab={tab} />
                )}
                <article>
                  <div dangerouslySetInnerHTML={{ __html: page.html }} />
                  {updates && <ReleaseCards />}
                </article>
                {listed && !playground && <Neighbors current={meta.route} />}
              </>
            )}
            <footer>
              <a href={`${site.repository}/issues`}>Report a problem</a>
              <a href="/llms.txt">llms.txt</a>
              <span>MIT License</span>
            </footer>
          </div>
        </main>
        {!home && !playground && (
          <OnThisPage headings={updates ? cardHeadings : page.headings} />
        )}
        {/* After the page in the document, so a phone shows the page first. */}
        <div
          className="menu-overlay"
          data-open={menu.open ? "" : undefined}
          onClick={() => menu.setOpen(false)}
        />
        <Sidebar
          tab={tab}
          current={meta.route}
          open={menu.open}
          drawer={menu.drawer}
          onClose={() => menu.setOpen(false)}
        />
      </div>
    </>
  );
}
