/** What acts with files are expected to do: the thing made of a file, and what a picture becomes. */
import { key, str, type Expect } from "./expected.ts";
import type { Args, Item, Json, Key } from "./protocol.ts";
import type { Fields } from "./view.ts";

/** The thing that `add_media` makes of a file, of which nothing has arrived yet. */
export function mediaItem(args: Args, by: Key, at: number, file: { size: number; type: string }): Item {
  const about: Record<string, Json> = Object.fromEntries(["width", "height", "seconds", "alt", "poster", "waveform"].flatMap((k) => { const v = args[k]; return v === undefined ? [] : [[k, v]]; }));
  return {
    author: by,
    made_at: new Date(at).toISOString(),
    is: { media: { type: file.type, size: file.size, arrived: 0, ...about }, ...(str(args.name) === null ? {} : { named: { name: key(args.name) } }) },
  };
}

const within = (places: Json | undefined, place: Json | undefined): boolean => Array.isArray(places) && place !== undefined && places.includes(place);

export const EXPECTED_FILES: Record<string, Expect> = {
  add_emoji: (args, a) => [{
    view: "emojis",
    where: (v) => within(v.places, args.place),
    edit: (rows) => {
      const emoji = key(args.picture);
      if ([...rows.keys()].some((id) => rows.get(id)?.emoji === emoji)) return;
      rows.set(emoji, { emoji, name: key(args.name), place: key(args.place), actor: a.me, actor_name: "" });
    },
  }],
  create_event: (args, a) => [{
    view: "events",
    where: (v) => within(v.places, args.place),
    edit: (rows) => {
      const thing = key(args.key);
      if ([...rows.keys()].some((id) => rows.get(id)?.thing === thing)) return;
      const event = Object.fromEntries(["starts", "ends", "zone", "place_name", "place_in", "repeats", "last"].map((k) => [k, args[k] ?? null]));
      const item: Item = {
        author: a.me,
        made_at: new Date(a.at).toISOString(),
        is: {
          event: { ...event, canceled: false },
          named: { name: key(args.name) },
          ...(str(args.text) === null ? {} : { said: { body: key(args.text), version: 1 } }),
          ...(str(args.picture) === null ? {} : { pictured: [{ use: "cover", picture: key(args.picture) }] as unknown as Fields }),
        },
      };
      rows.set(thing, { thing, place: key(args.place), item: item as unknown as Json });
    },
  }],
};
