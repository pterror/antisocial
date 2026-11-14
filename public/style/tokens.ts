/**
 * The design tokens every stylesheet here is written against. `public/chrome.css` declares them on
 * `:root` and `public/space.css` again on `:host`. The theme inputs are set by the theme level;
 * every other token is derived from them in CSS, and setting one directly overrides its
 * derivation.
 */
export interface Token {
  name: `--${string}`;
  kind: "color" | "length" | "font" | "number" | "background";
  label: string;
  /** Set by the theme level; the rest follow from these. */
  input: boolean;
}

export const TOKENS: readonly Token[] = [
  { name: "--accent", kind: "color", label: "Accent", input: true },
  { name: "--base", kind: "color", label: "Base", input: true },
  { name: "--bg", kind: "color", label: "Page", input: false },
  { name: "--surface", kind: "color", label: "Surface", input: false },
  { name: "--surface-2", kind: "color", label: "Raised", input: false },
  { name: "--text", kind: "color", label: "Text", input: false },
  { name: "--text-quiet", kind: "color", label: "Quiet text", input: false },
  { name: "--accent-text", kind: "color", label: "On accent", input: false },
  { name: "--accent-ink", kind: "color", label: "Accent as text", input: false },
  { name: "--line", kind: "color", label: "Lines", input: false },
  { name: "--good", kind: "color", label: "Good", input: false },
  { name: "--bad", kind: "color", label: "Bad", input: false },
  { name: "--font", kind: "font", label: "Body font", input: true },
  { name: "--font-heading", kind: "font", label: "Heading font", input: true },
  { name: "--font-size", kind: "length", label: "Text size", input: true },
  { name: "--radius", kind: "length", label: "Corners", input: true },
  { name: "--density", kind: "number", label: "Density", input: true },
  { name: "--gap", kind: "length", label: "Spacing", input: false },
  { name: "--motion", kind: "number", label: "Motion", input: true },
  { name: "--backdrop", kind: "background", label: "Background", input: true },
];

export const tokenNamed = (name: string): Token | undefined => TOKENS.find((t) => t.name === name);
