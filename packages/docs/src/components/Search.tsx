import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { excerpt, highlight, search, type Entry } from "../../lib/search.mjs";
import { Icon } from "./Icon";

function Marked({ text, query }: { text: string; query: string }) {
  return highlight(text, query).map((part, index) =>
    part.match ? <mark key={index}>{part.text}</mark> : part.text,
  );
}

/** The header's search button, and the dialog it or ⌘K opens. */
export function Search() {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [entries, setEntries] = useState<Entry[]>();
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [shortcut, setShortcut] = useState("⌘K");

  const open = () => {
    if (dialog.current?.open) return;
    dialog.current?.showModal();
    input.current?.select();
    if (entries) return;
    // Loaded on the first search, so a page costs a reader nothing for it.
    setFailed(false);
    import("virtual:search-index").then(
      (index) => setEntries(index.default),
      () => setFailed(true),
    );
  };
  const openLatest = useRef(open);
  openLatest.current = open;

  useEffect(() => {
    if (!/Mac|iPhone|iPad/u.test(navigator.userAgent)) setShortcut("Ctrl K");
    const onKey = (event: globalThis.KeyboardEvent) => {
      const typing =
        event.target instanceof HTMLElement &&
        event.target.closest("input, textarea, select, [contenteditable]");
      const command =
        event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey);
      if (!command && (event.key !== "/" || typing)) return;
      event.preventDefault();
      openLatest.current();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const results = entries ? search(entries, query) : [];
  const move = (index: number) => {
    setActive(index);
    document
      .getElementById(`result-${index}`)
      ?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // A key that confirms a word being composed is not a choice.
    if (event.nativeEvent.isComposing || results.length === 0) return;
    if (event.key === "ArrowDown") move((active + 1) % results.length);
    else if (event.key === "ArrowUp")
      move((active + results.length - 1) % results.length);
    else if (event.key === "Enter")
      document.getElementById(`result-${active}`)?.click();
    else return;
    event.preventDefault();
  };
  const message = failed
    ? "The search could not load. Check your connection and open it again."
    : query.trim() === ""
      ? "Search guides, modules, and commands."
      : !entries
        ? "Loading…"
        : results.length === 0
          ? `Nothing found for “${query.trim()}”.`
          : undefined;

  return (
    <>
      <button type="button" className="search-button" onClick={open}>
        <Icon name="search" />
        <span>Search</span>
        <kbd>{shortcut}</kbd>
      </button>
      <dialog
        ref={dialog}
        className="search"
        aria-label="Search the documentation"
        onClick={(event) => {
          // The dialog's box is covered by its content, so this is outside it.
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
      >
        <div className="search-box">
          <div className="search-field">
            <Icon name="search" />
            <input
              ref={input}
              type="text"
              role="combobox"
              aria-label="Search"
              aria-expanded={results.length > 0}
              aria-controls="results"
              aria-activedescendant={
                results.length > 0 ? `result-${active}` : undefined
              }
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              enterKeyHint="go"
              placeholder="Search the documentation"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onKeyDown}
            />
            <button
              type="button"
              className="icon-button"
              aria-label="Close search"
              onClick={() => dialog.current?.close()}
            >
              <Icon name="close" />
            </button>
          </div>
          <div role="status" className="search-message">
            {message}
          </div>
          <div id="results" role="listbox" aria-label="Results">
            {results.map((entry, index) => (
              <a
                key={entry.href}
                id={`result-${index}`}
                role="option"
                aria-selected={index === active}
                tabIndex={-1}
                href={entry.href}
                onPointerMove={() => setActive(index)}
                onClick={() => dialog.current?.close()}
              >
                <span className="result-place">
                  {entry.tab}
                  {entry.heading && ` › ${entry.page}`}
                </span>
                <strong>
                  <Marked text={entry.heading || entry.page} query={query} />
                </strong>
                <span className="result-text">
                  <Marked text={excerpt(entry.text, query)} query={query} />
                </span>
              </a>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
