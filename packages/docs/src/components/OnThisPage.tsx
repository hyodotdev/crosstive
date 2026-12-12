import { useEffect, useState } from "react";

import type { Heading } from "../pages";
import { Icon } from "./Icon";

/** Distance from the top of the window at which a section counts as read. */
const READING_LINE = 110;

/** The id of the section being read. */
function useCurrent(headings: Heading[]) {
  const [current, setCurrent] = useState<string>();
  useEffect(() => {
    const elements = headings
      .map(({ id }) => document.getElementById(id))
      .filter((element) => element !== null);
    const update = () => {
      const { scrollHeight, scrollTop, clientHeight } =
        document.documentElement;
      const atEnd =
        scrollTop > 0 && scrollTop + clientHeight >= scrollHeight - 2;
      const read = atEnd
        ? elements
        : elements.filter(
            (element) => element.getBoundingClientRect().top <= READING_LINE,
          );
      setCurrent(read.at(-1)?.id);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [headings]);
  return current;
}

/** Links to the page's sections, with the one being read marked. */
export function OnThisPage({ headings }: { headings: Heading[] }) {
  const current = useCurrent(headings);
  if (headings.length === 0) return <div className="contents" />;
  return (
    <nav className="contents" aria-labelledby="contents-title">
      <p id="contents-title">
        <Icon name="list" />
        On this page
      </p>
      <ul>
        {headings.map(({ id, text, depth }) => (
          <li key={id} data-depth={depth}>
            <a
              href={`#${id}`}
              aria-current={id === current ? "location" : undefined}
            >
              {text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
