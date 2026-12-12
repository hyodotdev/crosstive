export type Support = {
  id: string;
  name: string;
  support: "all" | "part" | "none";
};
export const PLATFORMS: Readonly<Record<string, string>>;
export function facadeName(member: { name: string; kind: string }): string;
export function supportOf(spec: unknown): Support[];
export function platformLine(spec: unknown): string;
export function exceptionsOf(
  spec: unknown,
): { name: string; works: boolean[] }[];
