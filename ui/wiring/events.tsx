import { mediaPath } from "../../client/files.ts";
import type { Item, Key } from "../../client/index.ts";
import { module, shared } from "../compose.tsx";
import { called } from "../item.ts";
import { createView } from "../live.ts";
import { events, eventsOptions } from "../modules/events.tsx";
import { whoIn } from "../parts/names.ts";
import { sendPicture } from "../parts/pictures.ts";
import { channelsHere } from "../parts/places.ts";
import { together, type Together } from "../parts/sending.ts";

/** How long after they're over events are still listed, in ms. */
const LISTED = 30 * 86_400_000;

const iso = (at: number): string => new Date(at).toISOString();

/** The space's events, by when they first start. */
const eventsHere = shared((app) => {
  // To the day, so whoever asks on the same day asks the same.
  const from = iso(Math.floor((Date.now() - LISTED) / 86_400_000) * 86_400_000);
  return createView<{ thing: Key; item?: Item }>(app.client, () => (app.space.item?.is?.community === undefined ? null : { view: "events", args: { places: [app.space.thing], from } })).rows;
});

export default module({
  decode: eventsOptions.decode,
  about: { label: "Events", description: "The space's scheduled events and making one, or, inside items, the events a message shares.", places: "either", fields: eventsOptions.fields },
  make: (o, app, of) => {
    const channels = channelsHere(app, of);
    return events(o, {
      events: eventsHere(app, of),
      channels: () => channels.rows().map((c) => ({ id: c.thing, name: called(c.item) })),
      make: (e) => {
        const make = (by: Pick<Together, "act">, cover: Key | null) => by.act("create_event", {
          place: app.space.thing,
          name: e.name,
          starts: iso(e.start),
          ends: iso(e.end),
          zone: e.zone,
          ...("channel" in e.where ? { place_in: e.where.channel } : { place_name: e.where.place }),
          ...(e.description === "" ? {} : { text: e.description }),
          ...(e.repeats === null ? {} : { repeats: e.repeats }),
          ...(cover === null ? {} : { picture: cover }),
        }, cover === null ? {} : { whole: [cover] });
        const what = `The event “${e.name}”`;
        if (e.cover !== null) return sendPicture(app, what, e.cover, make);
        const by = together(app, what);
        return by.outcome(make(by, null));
      },
      cancel: (event) => app.act("cancel_event", { event }),
      answer: (event, answer) => app.act("rsvp", { event, answer }),
      share: (event, place) => app.act("say", { place, with: [event] }),
      answered: (event) => {
        const view = createView<{ person: Key; said: Readonly<Record<string, unknown>> | null }>(app.client, () => ({ view: "who", args: { thing: event, fact: "going" } }));
        return () => view.rows().map((r) => ({ id: r.person, name: whoIn(app)(r.person).name, value: typeof r.said?.answer === "string" ? r.said.answer : "" }));
      },
      picture: mediaPath,
      nameOf: (id) => whoIn(app)(id).name,
      link: () => new URL(app.links.space(app.space.thing), location.href).href,
      me: app.me,
      icon: app.icon,
    });
  },
});
