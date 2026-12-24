import type { Sample } from "./samples";
import { Empty, Screen, useColors } from "./ui";

const NAMES: Record<string, string> = {
  ios: "iOS",
  android: "Android",
  tvos: "Apple TV",
  web: "the web",
};

/** `["android", "ios"]` → `iOS and Android`. */
export const platformNames = (platforms: string[]) =>
  Object.keys(NAMES)
    .filter((platform) => platforms.includes(platform))
    .map((platform) => NAMES[platform])
    .join(", ")
    .replace(/, ([^,]+)$/, " and $1");

/** Stands in for a sample whose modules do not work on this platform. */
export function Unavailable({ sample }: { sample: Sample }) {
  return (
    <Screen>
      <Empty
        icon={sample.icon}
        color={useColors()[sample.tint]}
        title={`This one works on ${platformNames(sample.platforms)}`}
      >
        {sample.summary} This platform does not have what it needs.
      </Empty>
    </Screen>
  );
}
