import fs from "fs";
import path from "path";
import { font } from "./theme";

// React Native has no inherited app-wide font, so a text style that forgets one falls back to the system font.
test("every text style picks a font from the theme, never a fontWeight", () => {
  const dir = path.join(__dirname, "app");
  const lines = (fs.readdirSync(dir, { recursive: true }) as string[])
    .filter((f) => f.endsWith(".tsx"))
    .flatMap((f) => fs.readFileSync(path.join(dir, f), "utf8").split("\n"));
  expect(lines.filter((l) => l.includes("fontSize:") && !l.includes("...font."))).toEqual([]);
  expect(lines.filter((l) => l.includes("fontWeight"))).toEqual([]);
});

// A family name that isn't loaded silently draws the system font.
test("every theme font is loaded by the root layout", () => {
  const layout = fs.readFileSync(path.join(__dirname, "app/_layout.tsx"), "utf8");
  const loaded = /useFonts\(\{([^}]*)\}\)/.exec(layout)![1].split(",").map((s) => s.trim());
  for (const { fontFamily } of Object.values(font)) expect(loaded).toContain(fontFamily);
});
