/**
 * What each act is expected to do, so it shows at once. An act without an entry shows when the
 * server has done it. `Client.expect` adds entries for acts somebody else brings.
 */
import { WORLD } from "./protocol.ts";
import type { Args, Item, Json, Key, Mark, Row } from "./protocol.ts";
import { marked, type Expected, type Fields } from "./view.ts";

/** What an expectation can look at: who is acting, and what's held. */
export interface Around {
  me: Key;
  /** When it was done, in ms. */
  at: number;
  request: string;
  /** A thing as the server last gave it, if any open view has it. */
  item: (thing: Key) => Item | undefined;
  /** Which of the acts on their way it is, from 1. */
  nth: number;
  /** The newest position the server has given in a place, in microseconds. */
  newest: (place: Key) => number;
}

export type Expect = (args: Args, a: Around) => Expected[];

/** Those whose new thing is shown before the server has it, so its key has to be made on this side. */
export const MAKES: ReadonlySet<string> = new Set(["say", "create_channel", "start_thread", "open_poll", "forward", "create_list", "add_media", "create_event"]);

export const str = (v: Json | undefined): string | null => (typeof v === "string" ? v : null);
export const key = (v: Json | undefined): Key => (typeof v === "string" ? v : "");
const keys = (v: Json | undefined): Key[] => (Array.isArray(v) ? v.filter((k): k is string => typeof k === "string") : []);
export const yes = (a: Args): boolean => a.yes !== false;

export const count = (item: Item, what: string, by: number, total = 0): Item => {
  const was = item.counts?.[what];
  const n = (typeof was === "number" ? was : (was?.[0] ?? 0)) + by;
  const rest = Object.fromEntries(Object.entries(item.counts ?? {}).filter(([k]) => k !== what));
  if (n <= 0) return { ...item, counts: rest };
  return { ...item, counts: { ...rest, [what]: typeof was === "object" || total !== 0 ? [n, (typeof was === "object" ? was[1] : 0) + total] : n } };
};

/** Says or takes back one's own mark, and counts it, unless the item has it so already. */
const mark = (a: Around, thing: Key, what: string, same: (m: Mark) => boolean, on: boolean, fields: Fields = {}, counted = what): Expected => ({
  thing,
  alter: (item) => {
    const has = item.mine?.some((m) => m.what === what && same(m)) === true;
    if (has === on) return item;
    return count(marked(item, what, same, on ? { ...fields, what, at: new Date(a.at).toISOString() } : null), counted, on ? 1 : -1);
  },
});

/** A row of the person's own (`mine`), by the columns that tell it from the others. */
const own = (of: string, id: Key[], row: Fields | null): Expected => ({
  view: "mine",
  where: (args) => args.of === of,
  edit: (rows) => {
    const at = id.length === 1 ? (id[0] ?? "") : JSON.stringify(id);
    // The server's ids aren't this side's to make, so its rows are found by what they say.
    const found = [...rows.keys()].find((k) => {
      const r = rows.get(k);
      return r !== undefined && id.every((v, i) => r[OWN[of]?.[i] ?? ""] === v);
    });
    if (row === null) {
      if (found !== undefined) rows.delete(found);
    } else rows.set(found ?? at, { ...(found === undefined ? {} : rows.get(found)), ...row });
  },
});
const OWN: Readonly<Record<string, readonly string[]>> = {
  setting: ["about", "key"], mute: ["who"], hears: ["place", "why"], follow: ["place"], approved: ["who"], known_as: ["place"], refuses: ["who"], member: ["of"], seen: ["place"],
};

/** A new thing in a place, last until the server gives it its position. */
const arrives = (args: Args, a: Around, place: Key, is: Item["is"], more: Partial<Item> = {}, row: Partial<Row> = {}): Expected => ({
  in: place,
  thing: key(args.key),
  pos: Math.max(a.at * 1000, a.newest(place)) + a.nth,
  rank: str(args.rank),
  actor: a.me,
  shares: true,
  quiet: false,
  waiting: a.request,
  ...row,
  item: { author: a.me, made_at: new Date(a.at).toISOString(), ...(typeof args.dated === "string" ? { dated: args.dated } : {}), is, ...more },
});

/** The rows of a fact that goes along with a thing, which stand where a kind's one row does. */
const rowsOf = (...rows: Fields[]): Fields => rows as unknown as Fields;

/** The rows of a view that say `value` in `column`, wherever they're listed; null takes one out. */
const rowsWith = (view: string, column: string, value: Json, next: (row: Fields) => Fields | null, where?: (args: Args) => boolean): Expected => ({
  view,
  ...(where === undefined ? {} : { where }),
  edit: (rows) => {
    for (const id of [...rows.keys()]) {
      const r = rows.get(id);
      if (r?.[column] !== value) continue;
      const now = next(r);
      if (now === null) rows.delete(id);
      else rows.set(id, now);
    }
  },
});
const emojiRow = (emoji: Key, next: (row: Fields) => Fields | null): Expected => rowsWith("emojis", "emoji", emoji, next);
/** Somebody's own page, wherever it's shown. */
const personRow = (person: Key, next: (row: Fields) => Fields): Expected => rowsWith("person", "key", person, next);

/** A list with the one `same` finds in place of what it was, or taken out where that's null. */
const withOne = (list: Json | undefined, same: (x: Fields) => boolean, one: Fields | null): Fields[] => {
  const rest = (Array.isArray(list) ? (list as unknown as Fields[]) : []).filter((x) => !same(x));
  return one === null ? rest : [...rest, one];
};

/** Whom somebody refuses something: `openly` is all that a restriction refuses, and the rest come with a block. */
const refuses = (who: Key, restriction: boolean, on: boolean, until: string | null): Expected => ({
  view: "mine",
  where: (args) => args.of === "refuses",
  edit: (rows) => {
    const theirs = [...rows.keys()].filter((id) => { const r = rows.get(id); return r?.who === who && (r.act === "openly") === restriction; });
    if (!on) for (const id of theirs) rows.delete(id);
    else if (theirs.length === 0) rows.set(JSON.stringify([who, restriction]), { who, act: restriction ? "openly" : "see", until });
  },
});

/** Whether the viewer is in a thread, where threads are listed. */
const inThread = (args: Args, mine: boolean): Expected => ({
  view: "threads",
  edit: (rows) => { const r = rows.get(key(args.place)); if (r !== undefined && r.mine !== mine) rows.set(key(args.place), { ...r, mine, people: Math.max(0, Number(r.people ?? 0) + (mine ? 1 : -1)) }); },
});

export const EXPECTED: Record<string, Expect> = {
  say: (args, a) => {
    const text = str(args.text);
    const name = str(args.name);
    const refers = [
      ...(str(args.reply_to) === null ? [] : [{ how: "reply", to: key(args.reply_to) }]),
      ...(str(args.quotes) === null ? [] : [{ how: "quote", to: key(args.quotes) }]),
      ...keys(args.mentions).map((to) => ({ how: "mention", to })),
    ];
    const parts = keys(args.with).map((thing, i): Row => ({ thing, pos: a.at * 1000 + i, item: a.item(thing) ?? { author: a.me, made_at: new Date(a.at).toISOString() } }));
    const answered: Expected[] = str(args.reply_to) === null ? [] : [{ thing: key(args.reply_to), alter: (item) => count(item, "refers reply", 1) }];
    return [...answered, arrives(args, a, key(args.place), { ...(text === null ? {} : { said: { body: text, version: 1 } }), ...(name === null ? {} : { named: { name } }) }, { ...(refers.length === 0 ? {} : { refers }), ...(parts.length === 0 ? {} : { parts }) }, { quiet: args.quiet === true })];
  },
  create_channel: (args, a) => [
    arrives(args, a, key(args.place), { named: { name: key(args.name) }, channel: { topic: str(args.topic), style: str(args.style) ?? "chat" } }, {}, { quiet: true }),
  ],
  change: (args, a) => [personRow(key(args.thing), (r) => ({ ...r, about: key(args.text) })), { thing: key(args.thing), alter: (item) => ({ ...item, is: { ...item.is, said: { ...item.is?.said, body: key(args.text), ...(item.is?.said === undefined ? {} : { edited_at: new Date(a.at).toISOString() }) } } }) }],
  rename: (args) => [
    { thing: key(args.thing), alter: (item) => ({ ...item, is: { ...item.is, named: { ...item.is?.named, name: key(args.name) } } }) },
    personRow(key(args.thing), (r) => ({ ...r, name: key(args.name) })),
  ],
  describe: (args) => [{
    thing: key(args.place),
    alter: (item) => (item.is?.community === undefined || args.about === undefined ? item : { ...item, is: { ...item.is, community: { ...item.is.community, about: args.about } } }),
  }],
  set_picture: (args) => {
    const use = key(args.use);
    const one = str(args.picture) === null ? null : { use, picture: key(args.picture) };
    const next = (list: Json | undefined) => rowsOf(...withOne(list, (x) => x.use === use, one)) as unknown as Json;
    return [
      { thing: key(args.thing), alter: (item) => ({ ...item, is: { ...item.is, pictured: next(item.is?.pictured) as unknown as Fields } }) },
      personRow(key(args.thing), (r) => ({ ...r, pictures: next(r.pictures) })),
    ];
  },
  go_private: (args, a) => [personRow(a.me, (r) => ({ ...r, private: yes(args) }))],
  take_handle: (args) => (args.within === undefined ? [personRow(key(args.thing), (r) => ({ ...r, handle: key(args.name) }))] : []),
  set_detail: (args) => {
    const [label, value] = [key(args.label), str(args.value)];
    return [personRow(key(args.thing), (r) => ({ ...r, details: withOne(r.details, (x) => x.label === label, value === null ? null : { label, value }) }))];
  },
  be_known_as: (args, a) => (args.person === undefined || args.person === a.me ? [own("known_as", [key(args.place)], { place: key(args.place), person: a.me, name: str(args.name), picture: str(args.picture), about: str(args.about) })] : []),
  remove: (args) => [{ gone: key(args.thing) }, emojiRow(key(args.thing), () => null), rowsWith("roles", "role", key(args.thing), () => null)],
  move: (args, a) => {
    const item = a.item(key(args.thing));
    const to = key(args.to);
    const row: Expected = { in: to, thing: key(args.thing), pos: a.newest(to) + a.nth, rank: str(args.rank), actor: a.me, shares: true, ...(item === undefined ? {} : { item }) };
    return key(args.from) === to ? [row] : [{ out: key(args.from), thing: key(args.thing) }, row];
  },
  like: (args, a) => [mark(a, key(args.thing), "liked", () => true, yes(args))],
  emoji: (args, a) => [mark(a, key(args.thing), "reaction", (m) => m.emoji === args.emoji, yes(args), { emoji: args.emoji ?? "" }, `reaction ${key(args.emoji)}`)],
  view: (args, a) => [mark(a, key(args.thing), "viewed", () => true, true)],
  rsvp: (args, a) => [{
    thing: key(args.event),
    alter: (item) => {
      const was = item.mine?.find((m) => m.what === "going");
      if (str(was?.answer) === str(args.answer)) return item;
      const less = was === undefined ? item : count(item, `going ${str(was.answer) ?? ""}`, -1);
      if (args.answer == null) return marked(less, "going", () => true, null);
      return count(marked(less, "going", () => true, { what: "going", answer: args.answer, at: new Date(a.at).toISOString() }), `going ${key(args.answer)}`, 1);
    },
  }],
  vote: (args, a) => [{
    thing: key(args.thing),
    alter: (item) => {
      const was = item.mine?.find((m) => m.what === "vote")?.value ?? 0;
      const now = args.value ?? 0;
      if (was === now || typeof was !== "number" || typeof now !== "number") return item;
      const next = marked(item, "vote", () => true, now === 0 ? null : { what: "vote", value: now, at: new Date(a.at).toISOString() });
      return count(next, "vote", (now === 0 ? 0 : 1) - (was === 0 ? 0 : 1), now - was);
    },
  }],
  choose: (args, a) => {
    const chosen = new Set(keys(args.answers));
    const poll = key(args.poll);
    return [
      ...(a.item(poll)?.parts ?? []).filter((p) => p.rank != null).map((p) => mark(a, p.thing, "chose", () => true, chosen.has(p.thing), { poll })),
      {
        view: "poll",
        where: (v) => v.poll === args.poll,
        edit: (rows) => {
          for (const id of [...rows.keys()]) {
            const r = rows.get(id);
            if (r === undefined) continue;
            const now = chosen.has(key(r.answer));
            if (now !== (r.mine === true)) rows.set(id, { ...r, mine: now, chosen: Math.max(0, Number(r.chosen ?? 0) + (now ? 1 : -1)) });
          }
        },
      },
    ];
  },
  open_poll: (args, a) => {
    const text = str(args.text);
    const question = key(args.question);
    const emojis = Array.isArray(args.emojis) ? args.emojis : [];
    const at = new Date(a.at).toISOString();
    // The answers get keys of the server's making, so nobody can choose among these.
    const answers = (Array.isArray(args.options) ? args.options : []).map((name, i): Row => ({ thing: `${key(args.key)}/${String(i)}`, pos: a.at * 1000 + i, rank: String(i).padStart(9, "0"), item: { author: a.me, made_at: at, is: { named: { name }, ...(key(emojis[i]) === "" ? {} : { detail: rowsOf({ label: "emoji", value: emojis[i] ?? "" }) }) } } }));
    return [arrives(args, a, key(args.place), { said: { body: text ?? question }, ...(text === null ? {} : { named: { name: question } }), poll: { answers: args.answers ?? 1, ends: str(args.ends), secret: args.secret === true } }, { parts: answers })];
  },
  end_poll: (args, a) => [{ thing: key(args.poll), alter: (item) => (item.is?.poll === undefined ? item : { ...item, is: { ...item.is, poll: { ...item.is.poll, ends: typeof item.is.poll.ends === "string" && Date.parse(item.is.poll.ends) <= a.at ? item.is.poll.ends : new Date(a.at).toISOString() } } }) }],
  cancel_event: (args) => [{ thing: key(args.event), alter: (item) => (item.is?.event === undefined ? item : { ...item, is: { ...item.is, event: { ...item.is.event, canceled: yes(args) } } }) }],
  forward: (args, a) => {
    const item = a.item(key(args.thing));
    if (item === undefined) return [];
    return [arrives(args, a, key(args.place), { ...item.is, forwarded: rowsOf({ source: null, at: item.dated ?? item.made_at }) }, { ...(item.parts === undefined ? {} : { parts: item.parts.filter((p) => p.item?.is?.channel === undefined) }), refers: [{ how: "forward", to: key(args.thing) }] })];
  },
  rename_emoji: (args) => [emojiRow(key(args.emoji), (r) => ({ ...r, name: key(args.name) }))],
  pin: (args, a) => [{
    view: "pins",
    where: (v) => v.place === args.place,
    edit: (rows) => {
      const thing = key(args.thing);
      const found = [...rows.keys()].find((k) => rows.get(k)?.thing === thing);
      const item = a.item(thing);
      if (!yes(args)) {
        if (found !== undefined) rows.delete(found);
      } else if (found === undefined) rows.set(thing, { thing, actor: a.me, at: new Date(a.at).toISOString(), rank: str(args.rank), ...(item === undefined ? {} : { item: item as unknown as Json }) });
    },
  }],

  /** What they wrote in a text is among its edits until the server has given it a version. */
  merge: (args, a) => (typeof args.edit !== "string" ? [] : [{ view: "text", where: (v) => v.thing === args.thing, edit: (rows) => { rows.set(a.request, { edit: args.edit ?? "" }); } }]),
  refer_to: (args) => {
    const [how, to] = [str(args.how) ?? "link", key(args.target)];
    return [{ thing: key(args.thing), alter: (item) => {
      const has = item.refers?.some((r) => r.how === how && r.to === to) === true;
      return has === yes(args) ? item : { ...item, refers: has ? (item.refers ?? []).filter((r) => r.how !== how || r.to !== to) : [...(item.refers ?? []), { how, to }] };
    } }];
  },
  read_to: (args) => [{
    view: "unread",
    edit: (rows) => {
      const r = rows.get(key(args.place));
      if (r !== undefined && typeof args.pos === "number" && (typeof r.last !== "number" || args.pos >= r.last)) rows.set(key(args.place), { ...r, n: 0, mentions: 0, first: null });
    },
  }],
  set_mine: (args) => {
    const about = str(args.about) ?? WORLD;
    const value = args.value ?? null;
    return [{
      view: "mine",
      where: (v) => v.of === "setting",
      edit: (rows) => {
        const found = [...rows.keys()].find((k) => {
          const r = rows.get(k);
          return r?.key === args.key && r?.about === about;
        });
        if (value === null) {
          if (found !== undefined) rows.delete(found);
        } else rows.set(found ?? `${about} ${key(args.key)}`, { ...(found === undefined ? { about } : rows.get(found)), key: key(args.key), value });
      },
    }];
  },
  mute: (args) => [own("mute", [key(args.who)], yes(args) ? { who: key(args.who), until: str(args.until) } : null)],
  block: (args) => [refuses(key(args.who), false, yes(args), str(args.until))],
  restrict: (args) => [refuses(key(args.who), true, yes(args), str(args.until))],
  hear: (args) => [own("hears", [key(args.place), key(args.why)], args.yes === null ? null : { place: key(args.place), why: key(args.why), yes: yes(args), followed: args.followed === true })],
  follow: (args, a) => [
    own("follow", [key(args.place)], yes(args) ? { place: key(args.place), since: new Date(a.at).toISOString() } : null),
    { view: "person", where: (v) => v.person === args.place, edit: (rows) => { for (const id of [...rows.keys()]) { const r = rows.get(id); if (r !== undefined && r.i_follow !== yes(args)) rows.set(id, { ...r, i_follow: yes(args), followers: Math.max(0, Number(r.followers ?? 0) + (yes(args) ? 1 : -1)) }); } } },
  ],
  approve: (args, a) => [
    own("approved", [key(args.person)], yes(args) ? { who: key(args.person), since: new Date(a.at).toISOString() } : null),
    { view: "requests", edit: (rows) => { for (const id of [...rows.keys()]) if (["friend", "follow"].includes(key(rows.get(id)?.what)) && rows.get(id)?.person === args.person) rows.delete(id); } },
  ],
  ignore: (args) => (yes(args) ? [rowsWith("requests", "person", key(args.who), (r) => (r.what === "friend" || r.what === "follow" ? null : r))] : []),
  change_role: (args) => [rowsWith("roles", "role", key(args.role), (r) => ({
    ...r,
    ...(str(args.name) === null ? {} : { name: key(args.name) }),
    ...(str(args.color) === null ? {} : { color: args.color === "" ? null : key(args.color) }),
    ...(typeof args.apart === "boolean" ? { apart: args.apart } : {}),
    ...(typeof args.mentionable === "boolean" ? { mentionable: args.mentionable } : {}),
    ...(typeof args.rank === "number" ? { rank: args.rank } : {}),
  }))],
  send_away: (args) => [rowsWith("members", "person", key(args.person), () => null, (v) => v.place === args.place)],
  end_invite: (args) => [rowsWith("invites", "code", key(args.code), () => null)],
  pause_invites: (args) => [{
    view: "facts",
    where: (v) => v.fact === "invites_paused" && v.thing === args.place,
    edit: (rows) => {
      for (const id of [...rows.keys()]) rows.delete(id);
      if (yes(args)) rows.set(key(args.place), { place: key(args.place), until: str(args.until) });
    },
  }],
  give_role: (args) => [{
    view: "facts",
    where: (v) => v.fact === "member" && v.thing === args.role,
    edit: (rows) => {
      const found = [...rows.keys()].find((k) => rows.get(k)?.person === args.person);
      if (!yes(args)) { if (found !== undefined) rows.delete(found); } else if (found === undefined) rows.set(key(args.person), { of: key(args.role), person: key(args.person) });
    },
  }],
  /** The thread is in what was said about it, or in the channel; which channel a message is in isn't known here, so its list of threads has it only then. */
  start_thread: (args, a) => {
    const on = a.item(key(args.on));
    const is = { named: { name: key(args.name) }, channel: { style: str(args.style) ?? "thread", joins: true } };
    const more = { counts: { member: 1 } };
    const part: Row = { thing: key(args.key), pos: a.at * 1000, item: { author: a.me, made_at: new Date(a.at).toISOString(), is, ...more } };
    const inPlace = on?.is?.channel !== undefined || on?.is?.between_us !== undefined;
    return [
      ...(inPlace ? [arrives(args, a, key(args.on), is, more, { quiet: true })] : [{ thing: key(args.on), alter: (item: Item): Item => (item.parts?.some((p) => p.thing === part.thing) === true ? item : { ...item, parts: [...(item.parts ?? []), part] }) }]),
      own("member", [part.thing], { of: part.thing, person: a.me, since: new Date(a.at).toISOString() }),
      {
        view: "threads",
        where: (v) => inPlace && v.place === args.on,
        edit: (rows) => { if (rows.get(part.thing) === undefined) rows.set(part.thing, { thing: part.thing, name: key(args.name), last: new Date(a.at).toISOString(), closed: false, actor: a.me, on: key(args.on), people: 1, mine: true }); },
      },
    ];
  },
  close_channel: (args) => [{
    view: "threads",
    edit: (rows) => { const r = rows.get(key(args.channel)); if (r !== undefined && r.closed !== yes(args)) rows.set(key(args.channel), { ...r, closed: yes(args) }); },
  }],
  label_it: (args) => [{ thing: key(args.thing), alter: (item) => ({ ...item, is: { ...item.is, labeled: rowsOf(...keys(args.labels).map((label) => ({ label }))) } }) }],
  join_in: (args, a) => [
    own("member", [key(args.place)], { of: key(args.place), person: a.me, since: new Date(a.at).toISOString() }),
    inThread(args, true),
  ],
  leave: (args) => [
    own("member", [key(args.place)], null),
    inThread(args, false),
    { view: "my_places", edit: (rows) => { for (const id of [...rows.keys()]) if (rows.get(id)?.place === args.place) rows.delete(id); } },
  ],
};

/** Those named in a row, whose names a kept view needs with it. */
export function peopleIn(row: Fields): Key[] {
  const out: Key[] = [];
  const of = (r: Row) => {
    if (typeof r.actor === "string") out.push(r.actor);
    if (typeof r.item?.author === "string") out.push(r.item.author);
    for (const p of r.item?.parts ?? []) of(p);
  };
  of(row as unknown as Row);
  if (typeof row.person === "string") out.push(row.person);
  return out;
}
