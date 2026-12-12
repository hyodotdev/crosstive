import type { Support } from "../../lib/platforms.mjs";

/** The platforms a module works on; a dashed one lacks some members. */
export function Platforms({ support }: { support: Support[] }) {
  return (
    <span className="platforms">
      {support
        .filter((platform) => platform.support !== "none")
        .map(({ id, name, support }) => (
          <span key={id} data-support={support}>
            {name}
            {support === "part" && <span className="hidden"> in part</span>}
          </span>
        ))}
    </span>
  );
}
