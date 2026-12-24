import type { Support } from "../../lib/platforms.mjs";
import { PLAYGROUND_PAGE } from "../../lib/content.mjs";
import { routeOf } from "../pages";
import { platformNames, sampleOf } from "../samples";
import { Icon } from "./Icon";

/** The way from a module's page to the sample that uses it. */
export function TryIt({
  module,
  support,
}: {
  module: string;
  /** Where the module works. */
  support: Support[];
}) {
  const sample = sampleOf(module);
  if (!sample) return null;
  return (
    <p className="try-it">
      <a href={`${routeOf(PLAYGROUND_PAGE)}#${sample.id}`}>
        <Icon name="play" />
        Try it in the playground
      </a>
      <span>
        {sample.platforms.includes("web")
          ? sample.title
          : `${sample.title}, which runs on a device with ${platformNames(support.filter((one) => one.support !== "none" && sample.platforms.includes(one.id)).map(({ id }) => id))}`}
      </span>
    </p>
  );
}
