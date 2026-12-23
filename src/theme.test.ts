import fs from "fs";
import path from "path";

// React Native has no inherited app-wide font, so a text style that forgets one falls back to the system font.
test("every text style picks a font from the theme, never a fontWeight", () => {
  const dir = path.join(__dirname, "app");
  const lines = (fs.readdirSync(dir, { recursive: true }) as string[])
    .filter((f) => f.endsWith(".tsx"))
    .flatMap((f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n"));
  expect(lines.filter((l) => l.includes("fontSize:") && !l.includes("...font."))).toEqual([]);
  expect(lines.filter((l) => l.includes("fontWeight"))).toEqual([]);
});
