/**
 * The design tokens every stylesheet here is written against. `public/space.css` and
 * `public/chrome.css` define and use them on `:root`; a theme or a space's owner replaces any of
 * them (on `:host` inside a space) and everything that uses them follows.
 */
export interface Token {
  name: `--${string}`;
  kind: "color" | "length" | "font" | "number";
  label: string;
}

export const TOKENS: readonly Token[] = [
  { name: "--bg", kind: "color", label: "Page" },
  { name: "--surface", kind: "color", label: "Surface" },
  { name: "--surface-2", kind: "color", label: "Raised" },
  { name: "--text", kind: "color", label: "Text" },
  { name: "--text-quiet", kind: "color", label: "Quiet text" },
  { name: "--accent", kind: "color", label: "Accent" },
  { name: "--accent-text", kind: "color", label: "On accent" },
  { name: "--line", kind: "color", label: "Lines" },
  { name: "--good", kind: "color", label: "Good" },
  { name: "--bad", kind: "color", label: "Bad" },
  { name: "--font", kind: "font", label: "Font" },
  { name: "--font-size", kind: "length", label: "Text size" },
  { name: "--radius", kind: "length", label: "Corners" },
  { name: "--gap", kind: "length", label: "Spacing" },
];
