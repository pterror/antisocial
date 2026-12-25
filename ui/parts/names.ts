/** What people and places are called, and pictured by, where they're shown. */
import type { Key, Row } from "../../client/index.ts";
import type { App } from "../compose.tsx";
import { between, called, kindOf } from "../item.ts";
import type { Shown } from "../people.ts";

/** Somebody as they're known in the space. */
export const whoIn = (app: App) => (id: Key): Shown => app.people.who(id, app.space.thing);

/** What a place is called: its name, else that of whoever is in it with the viewer. */
export const nameOf = (app: App) => (place: Row): string => {
  const name = called(place.item);
  if (name !== "") return name;
  const others = between(place.item).filter((p) => p !== app.me);
  return others.map((p) => app.people.who(p).name).join(", ") || "Just you";
};

/** The same, as it's written among words: a channel with its sign. */
export const signedName = (app: App) => (place: Row): string => `${kindOf(place.item) === "place.channel" ? "#" : ""}${nameOf(app)(place)}`;

/** The picture a place is known by: that of the one other person in it, where there's one. */
export const pictureIn = (app: App) => (place: Row): string | null => {
  const others = between(place.item).filter((p) => p !== app.me);
  const [other] = others;
  return others.length === 1 && other !== undefined ? app.people.who(other).picture : null;
};

/** A place's name with the space it's in, where it's a channel of one: "#general · pond people". */
export const nameInSpace = (app: App) => (place: Row, space: string): string => `${signedName(app)(place)}${kindOf(place.item) === "place.channel" && space !== "" ? ` · ${space}` : ""}`;
