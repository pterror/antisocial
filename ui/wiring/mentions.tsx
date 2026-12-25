import type { Key } from "../../client/index.ts";
import { module, shared } from "../compose.tsx";
import { createView } from "../live.ts";
import { mentions, mentionsOptions, mentionSuggest, named, type MentionWritingNeeds, type RoleName } from "../modules/mentions.tsx";
import { handleOf } from "../parts/handles.ts";
import { createMay } from "../parts/may.ts";
import { membersHere, rolesHere } from "../parts/roles.ts";

/** How many people are suggested at once. */
const OFFERED = 8;
/** How long sending waits to know whose a handle is, in ms. */
const PATIENCE = 2000;

/** What writing and reading mentions here both go by. */
const here = shared((app, of) => {
  const everyone = () => app.space.thing;
  const community = () => app.space.item?.is?.community !== undefined;
  const all = rolesHere(app, of);
  const members = membersHere(app, of);
  const talking = createView<{ person: Key; name: string }>(app.client, () => (community() || app.shown === null ? null : { view: "members", args: { place: app.shown.thing } }));
  const may = createMay(app, () => (community() ? everyone() : null), ["call"]);
  const mayCall = () => may("call");
  const roles = (): RoleName[] => all.rows().map((r) => ({ id: r.role, name: r.name, color: r.color, mine: r.mine, offered: r.mentionable || mayCall() }));
  /** People by their handles, as far as they've come up. */
  const known = new Map<string, Key>();

  const find = async (start: string): Promise<{ handle: string; thing: Key }[]> => {
    const r = await app.client.once("find", { start, count: 50 });
    const found = r.ok ? r.rows.flatMap((x) => (typeof x.handle === "string" && typeof x.thing === "string" ? [{ handle: x.handle, thing: x.thing }] : [])) : [];
    for (const f of found) known.set(f.handle.toLowerCase(), f.thing);
    return found;
  };
  const handle = async (person: Key): Promise<string | null> => {
    const r = await app.client.once("person", { person });
    const h = r.ok ? r.rows[0]?.handle : null;
    if (typeof h !== "string") return null;
    known.set(h.toLowerCase(), person);
    return h;
  };
  const writing: MentionWritingNeeds = {
    people: async (prefix) => {
      const handles = new Map((prefix === "" ? [] : await find(prefix)).map((f) => [f.thing, f.handle]));
      const people = (community() ? members.rows() : talking.rows()).filter((m) => m.person !== app.me && (handles.has(m.person) || m.name.toLowerCase().startsWith(prefix))).slice(0, OFFERED);
      const out = await Promise.all(people.map(async (m) => ({ handle: handles.get(m.person) ?? (await handle(m.person)), name: m.name })));
      return out.flatMap((p) => (p.handle === null ? [] : [{ handle: p.handle, name: p.name }]));
    },
    whose: async (word) => {
      const late = new Promise((yes) => { setTimeout(yes, PATIENCE); });
      if (!known.has(word)) await Promise.race([find(word), late]);
      return known.get(word) ?? null;
    },
    roles,
    everyone,
    mayCall,
  };
  return { roles, everyone, writing };
});

export default module({
  decode: mentionsOptions.decode,
  about: { label: "Mentions", description: "People, roles and everyone named in the words, offered while writing, and a mark on what mentions the viewer.", places: "item", fields: mentionsOptions.fields },
  lends: {
    suggest: (o, app, of) => [mentionSuggest(o, here(app, of).writing)],
    mentioned: (o, app, of) => (text) => named(o, here(app, of).writing, text),
  },
  make: (o, app, of) => {
    const { roles, everyone } = here(app, of);
    const handle = handleOf(app, of);
    return mentions(o, { me: app.me, myHandle: () => handle(app.me).slice(1), roles, everyone });
  },
});
