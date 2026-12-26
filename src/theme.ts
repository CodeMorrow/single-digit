// Color tokens from the design rules. Screens use token names only, so the palette can be swapped.
export const light = {
  paper: "#F6F5EF",
  card: "#FFFFFF",
  ink: "#15171A",
  muted: "#545B57",
  line: "#DAD8CE",
  green: "#1D5C36",
  flag: "#B8420B",
  watch: "#8A5A00",
  note: "#FFF8E6",
  noteBorder: "#E8D9A8",
  done: "#E7F0EA",
  map: "#2E4630",
  // text on solid green and flag fills (resume card, selected chip, plays-like card). Dark keeps white because those
  // fills keep their light values; screens still fill with `green`/`flag`, so dark needs fill tokens (dark-theme work).
  onGreen: "#FFFFFF",
  // text on the primary button
  onInk: "#FFFFFF",
  // the satellite map's rings, labels and marks: same in both themes
  onMap: "#FFFFFF",
  mapLabel: "#15171A",
  // the drawn hole on Play, over `map`: same in both themes
  fairway: "#4E7A48",
  turf: "#86B86B",
  water: "#3F6E86",
  sand: "#E4D3A0",
  // chart bars that aren't highlighted (shapes only, never text)
  chart: "#8A9A8F",
};

// Text values; solid green and flag fills keep the light values (design rules › Dark theme).
export const dark: typeof light = {
  paper: "#121513",
  card: "#1B1F1C",
  ink: "#ECEBE4",
  muted: "#A3ABA6",
  line: "#2E3530",
  green: "#7CC79A",
  flag: "#F28C55",
  watch: "#E2AE48",
  note: "#2A2415",
  noteBorder: "#5A4A22",
  done: "#16281D",
  // the map placeholder and its label pills don't change in dark (design rules)
  map: "#2E4630",
  onGreen: "#FFFFFF",
  // the primary button turns light in dark (#ECEBE4 fill), so its text is dark
  onInk: "#15171A",
  onMap: "#FFFFFF",
  mapLabel: "#15171A",
  fairway: "#4E7A48",
  turf: "#86B86B",
  water: "#3F6E86",
  sand: "#E4D3A0",
  chart: "#6E7D73",
};

// Tee colors as offered on the tee set screen; a tee's name is its color.
export const teeColours: [string, string][] = [
  ["Blue", "#2B5DB8"],
  ["White", "#FFFFFF"],
  ["Gold", "#D4A72C"],
  ["Red", "#C23B22"],
];

// shortcut: light only (design rules); follow the phone's setting when dark is added.
export const color = light;

// Spread one into every text style. The family name carries the weight, so styles never set fontWeight.
// Loaded in app/_layout.tsx. Display (Space Grotesk) is for numbers and screen titles.
export const font = {
  regular: { fontFamily: "Inter_400Regular" },
  semibold: { fontFamily: "Inter_600SemiBold" },
  bold: { fontFamily: "Inter_700Bold" },
  display: { fontFamily: "SpaceGrotesk_700Bold" },
};

// Type scale and corner radii from the design rules.
export const size = { caption: 11, label: 13, body: 15, button: 17, heading: 20, title: 28, yardage: 40, playsLike: 44, index: 56, center: 68 };
export const radius = { small: 10, card: 14, hero: 16, pill: 22 };
