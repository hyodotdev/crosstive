// Where each module works, read from its spec: the site's badges and tables,
// the line in each module's README, and the audits all come from here.

/** The platforms in the order the site lists them. */
export const PLATFORMS = Object.freeze({
  ios: "iOS",
  android: "Android",
  tvos: "Apple TV",
  web: "Web",
});

/** `sdk_int_android` → `sdkIntAndroid`, `idfv_ios` → `idfvIOS`. */
export const memberName = (snake) =>
  snake
    .replace(/_(ios|tvos)$/u, (_, platform) => platform.toUpperCase())
    .replace(/_(\w)/gu, (_, letter) => letter.toUpperCase());

/** What JavaScript calls: the member, or `onX` for an event. */
export function facadeName(member) {
  const name = memberName(member.name);
  return member.kind === "event"
    ? `on${name[0].toUpperCase()}${name.slice(1)}`
    : name;
}

const worksOn = (member, spec, platform) =>
  (member.platforms ?? spec.platforms).includes(platform);

/**
 * How much of a module works on each platform.
 * @param {any} spec The module's `spec.ir.json`.
 * @returns {{id: string, name: string, support: "all" | "part" | "none"}[]}
 */
export function supportOf(spec) {
  // `idfvIOS` says where it works in its name, so it makes no platform partial.
  const shared = spec.members.filter(
    ({ name }) => !/_(ios|android|tvos|web)$/u.test(name),
  );
  return Object.entries(PLATFORMS).map(([id, name]) => ({
    id,
    name,
    support: !spec.platforms.includes(id)
      ? "none"
      : shared.every((member) => worksOn(member, spec, id))
        ? "all"
        : "part",
  }));
}

/** `iOS, Android, Apple TV (part of it)`: the platforms a module works on. */
export const platformLine = (spec) =>
  supportOf(spec)
    .filter(({ support }) => support !== "none")
    .map(({ name, support }) =>
      support === "part" ? `${name} (part of it)` : name,
    )
    .join(", ");

/** The members that differ from their module, with the platforms of each. */
export const exceptionsOf = (spec) =>
  spec.members
    .filter((member) =>
      spec.platforms.some((platform) => !worksOn(member, spec, platform)),
    )
    .map((member) => ({
      name: facadeName(member),
      works: Object.keys(PLATFORMS).map((id) => worksOn(member, spec, id)),
    }));
