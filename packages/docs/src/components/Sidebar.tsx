import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { routeOf, titleOf } from "../pages";
import { PLAYGROUND_PAGE, UPDATES_PAGE } from "../../lib/content.mjs";
import {
  groupsOf,
  inBrowser,
  onDevice,
  useSample,
  type Sample,
} from "../samples";
import { cards, sections, tabs } from "../site";
import { remember } from "../storage";
import { Icon } from "./Icon";

/** Width of the sidebar in pixels; `styles.css` starts it at the same value. */
const WIDTH = { initial: 280, min: 220, max: 440, step: 20 };

function PageLink({
  id,
  current,
  label = titleOf(id),
}: {
  id: string;
  current: string;
  label?: string;
}) {
  const route = routeOf(id);
  return (
    <li>
      <a href={route} aria-current={route === current ? "page" : undefined}>
        {label}
      </a>
    </li>
  );
}

/** The playground's samples, in place of its one page. */
function SampleLinks() {
  const current = useSample();
  const group = (title: string, list: Sample[]) => (
    <div key={title} className="nav-section">
      <h2>{title}</h2>
      <ul>
        {list.map((sample) => (
          <li key={sample.id}>
            <a
              href={`#${sample.id}`}
              aria-current={sample === current ? "page" : undefined}
            >
              {sample.title}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
  return (
    <nav aria-label="Samples">
      {groupsOf(inBrowser).map(({ title, list }) => group(title, list))}
      {group("Needs a device", onDevice)}
    </nav>
  );
}

/** The first group follows the home page, under which it is listed. */
const introduction = sections[0];

function Navigation({ tab, current }: { tab: string; current: string }) {
  return (
    <nav aria-label={tab}>
      {tab === tabs[0] && (
        <ul>
          <PageLink id="index" current={current} label={introduction.title} />
          {introduction.pages.map((id) => (
            <PageLink key={id} id={id} current={current} />
          ))}
        </ul>
      )}
      {sections
        .filter((section) => section.tab === tab && section !== introduction)
        .map(({ title, pages }) => {
          // A group that is only an index page is the tab's overview.
          const overview = pages.length === 1 && pages[0].endsWith("/index");
          return (
            <div key={title} className="nav-section">
              {!overview && <h2>{title}</h2>}
              <ul>
                {pages.map((id) => (
                  <PageLink key={id} id={id} current={current} />
                ))}
                {pages.includes(UPDATES_PAGE) &&
                  cards.map((card) => (
                    <li key={card.id}>
                      <a href={`${routeOf(UPDATES_PAGE)}#${card.id}`}>
                        {card.version}: {card.title}
                      </a>
                    </li>
                  ))}
              </ul>
            </div>
          );
        })}
    </nav>
  );
}

/** The sidebar's right edge: drag or arrow keys set its width. */
function Edge() {
  const [width, setWidth] = useState(WIDTH.initial);
  const root = () => document.documentElement;
  useEffect(() => {
    setWidth(parseInt(getComputedStyle(root()).getPropertyValue("--sidebar")));
  }, []);
  const resize = (wanted: number) => {
    const next = Math.round(Math.min(WIDTH.max, Math.max(WIDTH.min, wanted)));
    root().style.setProperty("--sidebar", `${next}px`);
    remember("sidebar-width", String(next));
    setWidth(next);
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      resize(event.clientX);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const steps: Record<string, number> = {
      ArrowLeft: width - WIDTH.step,
      ArrowRight: width + WIDTH.step,
      Home: WIDTH.min,
      End: WIDTH.max,
    };
    if (!(event.key in steps)) return;
    event.preventDefault();
    resize(steps[event.key]);
  };
  return (
    <div
      className="sidebar-edge"
      role="separator"
      aria-label="Sidebar width"
      aria-orientation="vertical"
      aria-valuemin={WIDTH.min}
      aria-valuemax={WIDTH.max}
      aria-valuenow={width}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onKeyDown={onKeyDown}
      onDoubleClick={() => resize(WIDTH.initial)}
    />
  );
}

/** Hides the sidebar, and brings it back. */
function Toggle() {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    setClosed(document.documentElement.dataset.sidebar === "closed");
  }, []);
  const label = closed ? "Show sidebar" : "Hide sidebar";
  return (
    <button
      type="button"
      className="sidebar-toggle"
      aria-expanded={!closed}
      aria-controls="menu-pages"
      aria-label={label}
      title={label}
      onClick={() => {
        const next = closed ? "open" : "closed";
        document.documentElement.dataset.sidebar = next;
        remember("sidebar", next);
        setClosed(!closed);
      }}
    >
      <Icon name={closed ? "next" : "back"} />
    </button>
  );
}

/** Every link is a page load, so the list returns to where it was scrolled. */
function useScrollMemory(tab: string) {
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = list.current!;
    const key = `sidebar-scroll:${tab}`;
    element.scrollTop = Number(sessionStorage.getItem(key) ?? 0);
    const link = element.querySelector<HTMLElement>("[aria-current]");
    if (link) {
      const box = element.getBoundingClientRect();
      const { top, bottom } = link.getBoundingClientRect();
      if (top < box.top || bottom > box.bottom) {
        element.scrollTop += top - box.top - box.height / 2;
      }
    }
    const save = () => sessionStorage.setItem(key, String(element.scrollTop));
    window.addEventListener("pagehide", save);
    return () => window.removeEventListener("pagehide", save);
  }, [tab]);
  return list;
}

/** The pages of one tab. On a narrow screen it is the menu's drawer. */
export function Sidebar({
  tab,
  current,
  open,
  drawer,
  onClose,
}: {
  tab: string;
  current: string;
  open: boolean;
  drawer: React.RefObject<HTMLElement | null>;
  onClose: () => void;
}) {
  const list = useScrollMemory(tab);
  return (
    <aside
      ref={drawer}
      className="sidebar"
      id="menu"
      data-open={open ? "" : undefined}
    >
      <div ref={list} className="sidebar-pages" id="menu-pages">
        <div className="menu-head">
          <span>{tab}</span>
          <button
            type="button"
            className="icon-button"
            aria-label="Close menu"
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        {current === routeOf(PLAYGROUND_PAGE) ? (
          <SampleLinks />
        ) : (
          <Navigation tab={tab} current={current} />
        )}
      </div>
      <Edge />
      <Toggle />
    </aside>
  );
}
