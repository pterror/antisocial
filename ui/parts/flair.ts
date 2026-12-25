/** A line somebody has beside their name in one space, in colors of their choosing, kept with how they're known there. */
import { createSignal, type Accessor } from "solid-js";
import type { Fields, Key } from "../../client/index.ts";
import type { Answered } from "../../public/failure.tsx";
import { shared, type App } from "../compose.tsx";
import { createOne } from "../live.ts";

export interface Flair {
  text: string;
  /** `#rrggbb`, both or neither. */
  background: string | null;
  color: string | null;
}

/** The headings it's under among the details of somebody in a place. */
const [TEXT, BACKGROUND, COLOR] = ["flair", "flair background", "flair color"];
const HEX = /^#[0-9a-f]{6}$/i;

/** Somebody as `person` has them, as far as it's read here. */
interface Known {
  handle: string;
  flair: Flair | null;
}

function knownOf(row: Fields | null | undefined): Known {
  const details = (Array.isArray(row?.details) ? row.details : []) as unknown as readonly { label: string; value: string }[];
  const at = (label: string | undefined) => details.find((d) => d.label === label)?.value ?? "";
  const [text, background, color] = [at(TEXT), at(BACKGROUND), at(COLOR)];
  const colored = HEX.test(background) && HEX.test(color);
  return { handle: typeof row?.handle === "string" ? `@${row.handle}` : "", flair: text === "" ? null : { text, background: colored ? background : null, color: colored ? color : null } };
}

/**
 * How somebody is known in the space: their handle, and their flair. No list of people says either, so
 * each is asked about once, and only the viewer's own is kept up to date.
 */
export const knownHere = shared((app) => {
  const mine = createOne<Fields>(app.client, () => ({ view: "person", args: { person: app.me, place: app.space.thing } }));
  const asked = new Map<Key, Accessor<Known>>();
  return (person: Key): Known => {
    if (person === app.me) return knownOf(mine());
    let a = asked.get(person);
    if (a === undefined) {
      const [known, set] = createSignal(knownOf(null));
      asked.set(person, (a = known));
      if (person !== "") void app.client.once("person", { person, place: app.space.thing }).then((r) => { if (r.ok) set(knownOf(r.rows[0])); });
    }
    return a();
  };
});

/** Says the viewer's own; empty text, or no colors, takes it away. */
export const setFlair = (app: App, now: () => Flair | null) => async (to: Partial<Flair>): Promise<Answered> => {
  const is = now();
  const next = { text: "", background: null, color: null, ...is, ...to };
  const say = ([label, value, was]: readonly [string | undefined, string | null, string | null | undefined]) => ((value === "" ? null : value) === (was ?? null) ? [] : [app.act("set_detail_here", { place: app.space.thing, label, value: value === "" ? null : value })]);
  const done = await Promise.all(([[TEXT, next.text, is?.text], [BACKGROUND, next.background, is?.background], [COLOR, next.color, is?.color]] as const).flatMap(say));
  return done.find((d) => !d.ok) ?? { ok: true };
};
