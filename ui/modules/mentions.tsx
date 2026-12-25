/**
 * Mentioning: `@handle` for a person, `@role` for everyone who has a role in the space, and words
 * for everyone there (`@everyone`, `@here`). A mention is words in the text, and whom they reach is
 * said with it when it's sent. Placed inside items, it marks the items that mention the viewer, for
 * the stylesheet to highlight; its suggestions are handed to writers by the wiring.
 */
import type { EditorView } from "@codemirror/view";
import { Show } from "solid-js";
import type { Item, Key, Row } from "../../client/index.ts";
import { watchOf } from "../../public/space/heard.ts";
import { opt, options } from "../../public/space/options.ts";
import type { Suggest } from "../../public/text/editor.tsx";
import type { Overlay } from "../../public/text/reader.tsx";
import { refers } from "../item.ts";
import type { Named } from "../parts/suggest.ts";

export const mentionsOptions = options({
  /** Words that mention everyone in the space, or with `here`, those who are here now. */
  broadcast: opt.texts(["everyone", "here"]),
  /** Whether a role of the space can be mentioned by its name. */
  roles: opt.bool(true),
});

export type MentionsOptions = ReturnType<typeof mentionsOptions.decode>;

/** The word that mentions only those who are here. */
const HERE = "here";

export interface RoleName {
  id: Key;
  name: string;
  color: string | null;
  /** Whether the viewer has it. */
  mine: boolean;
  /** Whether the viewer may mention it. */
  offered: boolean;
}

export interface MentionsNeeds {
  me: Key;
  /** The viewer's handle, without its `@`; empty if it isn't known. */
  myHandle: () => string;
  roles: () => readonly RoleName[];
  /** What everyone here is mentioned by: the space. */
  everyone: () => Key;
}

/** Whether an `@` at `i` starts a mention: not inside a word or an address (`a@b.c`). */
const starts = (text: string, i: number): boolean => i === 0 || !/[\w.]/.test(text[i - 1] ?? "");
/** A handle after its `@`; a trailing dot ends the sentence, not the handle. */
const HANDLE = /^(?:\w[\w.]*\w|\w)/;

export interface Mention {
  from: number;
  to: number;
  /** The word after the `@`, lower case. */
  word: string;
  role: RoleName | null;
}

/** The mentions written in a text. A role's name can have spaces, and the longest that fits is meant. */
export function mentionsIn(text: string, roles: readonly RoleName[]): Mention[] {
  const byLength = roles.filter((r) => r.name !== "").toSorted((a, b) => b.name.length - a.name.length);
  const lower = text.toLowerCase();
  const out: Mention[] = [];
  for (let i = text.indexOf("@"); i >= 0; i = text.indexOf("@", i + 1)) {
    if (!starts(text, i)) continue;
    const after = lower.slice(i + 1);
    const role = byLength.find((r) => after.startsWith(r.name.toLowerCase()) && !/^\w/.test(after.slice(r.name.length))) ?? null;
    const word = role === null ? HANDLE.exec(after)?.[0] : role.name.toLowerCase();
    if (word !== undefined) out.push({ from: i, to: i + 1 + word.length, word, role });
  }
  return out;
}

/** How an item reaches the viewer by mention, if it does: by themselves, a role they have, or everyone. */
export function mentionOf(o: MentionsOptions, n: MentionsNeeds, item: Item | undefined): "you" | "role" | "everyone" | null {
  const named = refers(item, "mention");
  if (named.length === 0) return null;
  if (named.includes(n.me)) return "you";
  if (o.roles && n.roles().some((r) => r.mine && named.includes(r.id))) return "role";
  return named.includes(n.everyone()) ? "everyone" : null;
}

export function mentions(o: MentionsOptions, n: MentionsNeeds) {
  const roles = () => (o.roles ? n.roles() : []);
  /** Each mention in the words, marked with whom it reaches: the viewer, a role they have, everyone, or someone else. */
  const text: Overlay = {
    ranges: (from, to, asked) =>
      mentionsIn(asked.read(from, to), roles()).map((m) => {
        const who = m.role !== null ? (m.role.mine ? "role" : "other") : m.word === n.myHandle().toLowerCase() ? "you" : o.broadcast.includes(m.word) ? "everyone" : "other";
        return { from: from + m.from, to: from + m.to, class: "mention", attributes: { "data-mention": who, ...(m.role?.color == null ? {} : { style: `--role-colour: ${m.role.color}` }) } };
      }),
    watch: watchOf(() => JSON.stringify([n.myHandle(), roles()])),
  };
  return {
    text,
    item: (row: Row) => (
      <Show when={mentionOf(o, n, row.item)}>
        {(how) => <span class="mentioned" data-mentioned={how()} hidden />}
      </Show>
    ),
  };
}

export interface MentionWritingNeeds {
  /** People here whose handle or name starts with what's typed. */
  people: (prefix: string) => Promise<readonly { handle: string; name: string }[]>;
  /** Whose handle that is, or null. */
  whose: (handle: string) => Promise<Key | null>;
  roles: () => readonly RoleName[];
  everyone: () => Key;
  /** Whether the viewer may mention everyone here. */
  mayCall: () => boolean;
}

/** Whom a text the viewer sends reaches. Those they may not mention stay words. */
export async function named(o: MentionsOptions, n: MentionWritingNeeds, text: string): Promise<Named> {
  const all = mentionsIn(text, o.roles ? n.roles() : []);
  const reached = await Promise.all(
    all.map(async (m): Promise<Key | null> => {
      if (m.role !== null) return m.role.offered ? m.role.id : null;
      if (!o.broadcast.includes(m.word)) return n.whose(m.word);
      return m.word !== HERE && n.mayCall() ? n.everyone() : null;
    }),
  );
  return { mentions: [...new Set(reached.filter((k) => k !== null))], here: o.broadcast.includes(HERE) && n.mayCall() && all.some((m) => m.role === null && m.word === HERE) };
}

const insert = (text: string) => (view: EditorView, from: number, to: number) => {
  view.dispatch({ changes: { from, to, insert: `${text} ` }, selection: { anchor: from + text.length + 1 } });
};

/** Suggestions after `@`: people, then the space's roles, then the words for everyone. */
export function mentionSuggest(o: MentionsOptions, n: MentionWritingNeeds): Suggest {
  return async (read, pos) => {
    const m = /(?:^|[^\w.])@([\w.]*)$/.exec(read(Math.max(0, pos - 40), pos));
    if (m === null) return undefined;
    const typed = (m[1] ?? "").toLowerCase();
    const people = (await n.people(typed)).map((p) => ({ label: `@${p.handle}`, detail: p.name, apply: insert(`@${p.handle}`) }));
    const roles = o.roles ? n.roles().filter((r) => r.offered && r.name.toLowerCase().startsWith(typed)).map((r) => ({ label: `@${r.name}`, detail: "role", apply: insert(`@${r.name}`) })) : [];
    const everyone = n.mayCall() ? o.broadcast.filter((b) => b.startsWith(typed)).map((b) => ({ label: `@${b}`, detail: b === HERE ? "everyone online here" : "everyone here", apply: insert(`@${b}`) })) : [];
    const offered = [...people, ...roles, ...everyone];
    return offered.length === 0 ? undefined : { from: pos - typed.length - 1, to: pos, options: offered };
  };
}
