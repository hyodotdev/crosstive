import fs from "node:fs";
import path from "node:path";

const root = path.join(__dirname, "..");
const names = (folder: string, end: string): string[] =>
  fs
    .readdirSync(path.join(root, folder))
    .filter((file) => file.endsWith(end))
    .map((file) => file.slice(0, -end.length));

describe("stories", () => {
  const stories = names("stories", ".stories.tsx");

  it.each(names("examples", ".tsx"))(
    "%s has a story of its example",
    (name) => {
      expect(stories).toContain(name);
      const story = fs.readFileSync(
        path.join(root, "stories", `${name}.stories.tsx`),
        "utf8",
      );
      expect(story).toContain(`"../examples/${name}"`);
      expect(story).toMatch(new RegExp(`title: "[A-Za-z]+/${name}"`));
    },
  );
});
