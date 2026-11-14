/**
 * The typefaces the sites' own looks are set in, shipped with the UI so nothing is fetched from
 * elsewhere. Each is a variable font under the SIL Open Font License 1.1, from its Fontsource
 * package (the licence is in the package). Only the Latin and Latin Extended subsets ship.
 */
export interface Face {
  family: string;
  /** The Fontsource package, under node_modules/@fontsource-variable/. */
  pkg: string;
}

export const FACES: readonly Face[] = [
  { family: "Manrope", pkg: "manrope" },
  { family: "Nunito", pkg: "nunito" },
  { family: "Fraunces", pkg: "fraunces" },
  { family: "Inter", pkg: "inter" },
  { family: "DM Sans", pkg: "dm-sans" },
  { family: "Lora", pkg: "lora" },
];

/** Unicode ranges of the subsets shipped, as Fontsource's own stylesheets give them. */
const SUBSETS = {
  latin: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD",
  "latin-ext": "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF",
} as const;

export interface FontFile {
  /** The name it's published under, before its content hash. */
  name: string;
  /** Where it is, under node_modules. */
  source: string;
  face: Face;
  range: string;
}

export const FONT_FILES: readonly FontFile[] = FACES.flatMap((face) =>
  (Object.keys(SUBSETS) as (keyof typeof SUBSETS)[]).map((subset) => ({
    name: `${face.pkg}-${subset}`,
    source: `@fontsource-variable/${face.pkg}/files/${face.pkg}-${subset}-wght-normal.woff2`,
    face,
    range: SUBSETS[subset],
  })),
);

/** The `@font-face` rules for every shipped file served, by where each is served. */
export function fontFaces(urls: ReadonlyMap<string, string>): string {
  return FONT_FILES.flatMap((f) => {
    const url = urls.get(f.name);
    return url === undefined ? [] : [`@font-face { font-family: "${f.face.family}"; font-style: normal; font-display: swap; font-weight: 100 900; src: url("${url}") format("woff2-variations"); unicode-range: ${f.range}; }`];
  }).join("\n");
}
