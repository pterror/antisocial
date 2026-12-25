/** What each site's `demo.ts` makes its part of the demo world with. */
import type { mediaArgs } from "../client/files.ts";
import type { Args, Client, Json, Key } from "../client/index.ts";
import type { Ask } from "../client/session.ts";
import type { voice } from "../src/sounds.ts";

export interface Person {
  key: Key;
  ask: Ask;
  client: Client;
}

export type Name = "priya" | "wren" | "tomek" | "dae" | "gloria";

/** What the people of the demo world do things with. */
export interface Demoing {
  people: Record<Name, Person>;
  /** Does an act; throws if it's refused. */
  act: (p: Person, name: string, args: Args) => Promise<{ thing: Key; answer: Json }>;
  /** Does one that makes something; what it made. */
  make: (p: Person, name: string, args: Args) => Promise<Key>;
  /** Says something as if `minutesAgo`. Lists show what's said in the order it's said here, whatever it's dated. */
  say: (p: Person, place: Key, minutesAgo: number, text: string | null, more?: Args) => Promise<Key>;
  media: (p: Person, file: File, about: Omit<Parameters<typeof mediaArgs>[2], "name">) => Promise<Key>;
  /** A picture of something of theirs, for a use: `icon`, `banner`. */
  pictured: (p: Person, thing: Key, use: string, svg: string, width: number, height: number) => Promise<void>;
  /** Says a sound made in `src/sounds.ts`. */
  aloud: (p: Person, place: Key, minutesAgo: number, sound: ReturnType<typeof voice>) => Promise<void>;
}

/** What a site's `demo.ts` exports: its part of the world, giving the keys that scripts and tests go to, under names no other site uses. */
export type SiteDemo = (d: Demoing) => Promise<Record<string, Key>>;

export const HOUR = 60;
export const DAY = 24 * HOUR;
export const ago = (minutes: number): string => new Date(Date.now() - Math.round(minutes * 60_000)).toISOString();

/** A simple picture made here: a shape on a color, as SVG. */
export function picture(hue: number, shape: "circle" | "drop" | "leaf"): string {
  const fg = `hsl(${String((hue + 180) % 360)} 70% 60%)`;
  const body = shape === "circle" ? `<circle cx="200" cy="200" r="110" fill="${fg}"/>` : shape === "drop" ? `<path d="M200 60 C260 160 300 210 300 260 A100 100 0 0 1 100 260 C100 210 140 160 200 60Z" fill="${fg}"/>` : `<path d="M90 310 C90 150 210 80 320 80 C320 230 250 320 90 310Z" fill="${fg}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="hsl(${String(hue)} 55% 35%)"/>${body}</svg>`;
}

export const svgFile = (text: string, name: string): File => new File([text], name, { type: "image/svg+xml" });
