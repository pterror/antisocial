/**
 * Built-in client themes. Each is a whole stylesheet a viewer can take as their own theme and edit
 * from; most only replace tokens. The first, empty, is the base look.
 */
export interface Theme {
  name: string;
  css: string;
}

export const THEMES: readonly Theme[] = [
  { name: "Daylight", css: "" },
  {
    name: "Night",
    css: `:root, :host {
  --bg: #15171c;
  --surface: #1d2027;
  --surface-2: #272b34;
  --text: #e7e9ee;
  --text-quiet: #9aa1ad;
  --accent: #8ab4ff;
  --accent-text: #0d1526;
  --line: #333844;
  --chrome: #0f1115;
  --chrome-2: #1a1d23;
  color-scheme: dark;
}
`,
  },
  {
    name: "Moss",
    css: `:root, :host {
  --bg: #eef1e6;
  --surface: #f9faf4;
  --surface-2: #e2e8d4;
  --text: #24301f;
  --text-quiet: #61705a;
  --accent: #4f7a3a;
  --accent-text: #f4f8ee;
  --line: #cdd6bd;
  --chrome: #d9e0cb;
  --chrome-2: #e8edde;
  --radius: 14px;
  --font: "Iowan Old Style", Georgia, serif;
}
`,
  },
];
