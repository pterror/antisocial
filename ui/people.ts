/** Who people are, as whoever draws them asks: their name and picture now, and again when either is different. */
import { createSignal, type Accessor } from "solid-js";
import { mediaPath } from "../client/files.ts";
import type { Client, Key } from "../client/index.ts";

export interface Shown {
  id: Key;
  name: string;
  /** Where their picture is served. */
  picture: string | null;
}

export interface People {
  /** Somebody as they're known in a place, or everywhere. Somebody nothing was said of yet is "Someone". */
  who: (id: Key, place?: Key | null) => Shown;
}

export const pictureOf = (thing: Key | null | undefined): string | null => (thing == null ? null : mediaPath(thing));

export function createPeople(client: Client): People & { stop: () => void } {
  const asked = new Map<Key, { changed: Accessor<number>; change: () => void }>();
  const stop = client.onPeople((changed) => {
    for (const id of changed) asked.get(id)?.change();
  });
  return {
    stop,
    who(id, place = null) {
      let a = asked.get(id);
      if (a === undefined) {
        const [changed, set] = createSignal(0);
        a = { changed, change: () => { set((n) => n + 1); } };
        asked.set(id, a);
      }
      a.changed();
      const p = client.who(id, place);
      if (p === undefined) client.meet(id);
      return { id, name: p?.name ?? "Someone", picture: pictureOf(p?.picture) };
    },
  };
}
