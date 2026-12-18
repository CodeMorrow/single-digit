// Color tokens from the design rules. Screens use token names only, so dark is a swap later.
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
};

// shortcut: light only in slice 1 (design rules); follow the phone's setting when dark turns on.
export const color = light;
