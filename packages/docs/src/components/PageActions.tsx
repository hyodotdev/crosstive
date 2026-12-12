import { useState } from "react";

import { markdownOf, type PageMeta } from "../pages";
import { site } from "../site";
import { Icon } from "./Icon";

/** The tab whose pages are for people who work on Crosstive itself. */
const CONTRIBUTE_TAB = "Contribute";

function CopyPage({ id }: { id: string }) {
  const [state, setState] = useState<"Copy page" | "Copied" | "Copy failed">(
    "Copy page",
  );
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(await markdownOf(id));
      setState("Copied");
    } catch {
      setState("Copy failed");
    }
    setTimeout(() => setState("Copy page"), 1500);
  };
  return (
    <button type="button" className="scripted" onClick={copy}>
      <Icon name={state === "Copied" ? "check" : "copy"} />
      <span aria-live="polite">{state}</span>
    </button>
  );
}

/** A request for a coding assistant that starts from this page. */
function AssistantPrompt({ route, tab }: { route: string; tab: string }) {
  const brief =
    tab === CONTRIBUTE_TAB
      ? "In a clone of the Crosstive repository, run `bun run crosstive init --role module-author`"
      : "In my app, run `npx crosstive init --role app`";
  const prompt = `Read ${site.url}${route === "/" ? "" : route} and ${site.url}/llms.txt, then the pages it lists for my task.
${brief} and follow the brief it prints: it matches the Crosstive version the project installs.
Inspect the project and reuse its conventions. Ask me for what only I can decide, such as the text of an iOS permission prompt.
Make the change, then run the checks the brief names and build the platforms you can.
Show the commands you ran with their results, and what you could not verify.

My request: [describe what you want]`;
  return (
    <>
      <button type="button" popoverTarget="assistant">
        <Icon name="assistant" />
        Use with AI
      </button>
      <div
        id="assistant"
        className="assistant"
        popover="auto"
        role="dialog"
        aria-labelledby="assistant-title"
      >
        <div className="assistant-head">
          <p id="assistant-title">Use this page with AI</p>
          <button
            type="button"
            className="icon-button"
            popoverTarget="assistant"
            popoverTargetAction="hide"
            aria-label="Close"
          >
            <Icon name="close" />
          </button>
        </div>
        <p>
          Copy this into your coding assistant and add your request.{" "}
          <a href="/guides/ai-assistants">How it works</a>
        </p>
        <figure className="code">
          <figcaption>
            <span>Prompt</span>
            <button type="button" data-copy>
              Copy
            </button>
          </figcaption>
          <pre>
            <code>{prompt}</code>
          </pre>
        </figure>
      </div>
    </>
  );
}

/** What a reader can do with the page as a whole. */
export function PageActions({ meta, tab }: { meta: PageMeta; tab: string }) {
  return (
    <div className="actions">
      <CopyPage id={meta.id} />
      <AssistantPrompt route={meta.route} tab={tab} />
      <a
        href={`${site.repository}/blob/main/packages/docs/content/${meta.id}.md`}
      >
        <Icon name="edit" />
        Edit page
      </a>
    </div>
  );
}
