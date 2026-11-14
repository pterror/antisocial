/**
 * Mentioning: `@handle` for a person, `@role` for everyone holding a role in the space, and words
 * for everyone there (`@everyone`, `@here`). Mentions are words in the text; who they reach is read
 * from the text by whoever reads it (src/notifications.ts for being told). Placed inside items, it
 * marks the items that mention the viewer, for the stylesheet to highlight; its suggestions are
 * handed to writers by the wiring.
 */
import { Show } from "solid-js";
import type { EditorView } from "@codemirror/view";
import { textOf, type Thing } from "../../things.ts";
import type { Suggest } from "../../text/editor.tsx";
import type { Overlay } from "../../text/reader.tsx";
import { opt, options, type Obj } from "../options.ts";
import { watchOf } from "../heard.ts";

export const mentionsOptions = options({
  /** Words that mention everyone who reads the place. */
  broadcast: opt.texts(["everyone", "here"]),
  /** Whether a role held in the space can be mentioned by its name. */
  roles: opt.bool(true),
});

export type MentionsOptions = ReturnType<typeof mentionsOptions.decode>;
export const decodeMentions = (o: Obj): MentionsOptions => mentionsOptions.decode(o);

export interface MentionsNeeds {
  /** The viewer's handle, if they have one. */
  myHandle: () => string | null;
  /** The roles the viewer holds in the space drawn. */
  myRoles: () => readonly string[];
}

/** `@word`, not inside a word or an address (`a@b.c`); a trailing dot ends the sentence, not the handle. */
const MENTION = /(?<![\w.])@([\w][\w.]*[\w]|[\w])/g;

/** The words an item's text mentions, lower-cased, without their `@`. */
export function mentioned(text: string): string[] {
  return [...new Set([...text.matchAll(MENTION)].map((m) => (m[1] ?? "").toLowerCase()))];
}

/** How an item reaches the viewer by mention, if it does: by their handle, a role they hold, or a word for everyone. */
export function mentionOf(o: MentionsOptions, n: MentionsNeeds, item: Thing): "you" | "role" | "everyone" | null {
  const words = mentioned(textOf(item));
  const handle = n.myHandle()?.toLowerCase();
  if (handle !== undefined && words.includes(handle)) return "you";
  if (o.roles && n.myRoles().some((r) => words.includes(r.toLowerCase()))) return "role";
  if (o.broadcast.some((b) => words.includes(b.toLowerCase()))) return "everyone";
  return null;
}

export function mentions(o: MentionsOptions, n: MentionsNeeds) {
  /** Each mention in the words, marked with whom it reaches: the viewer, a role they hold, everyone, or someone else. */
  const text: Overlay = {
    ranges: (from, to, asked) => {
      const words = asked.read(from, to);
      const handle = n.myHandle()?.toLowerCase();
      const roles = new Set(n.myRoles().map((r) => r.toLowerCase()));
      return [...words.matchAll(MENTION)].map((m) => {
        const w = (m[1] ?? "").toLowerCase();
        const who = w === handle ? "you" : o.roles && roles.has(w) ? "role" : o.broadcast.includes(w) ? "everyone" : "other";
        return { from: from + m.index, to: from + m.index + m[0].length, class: "mention", attributes: { "data-mention": who } };
      });
    },
    watch: watchOf(() => `${n.myHandle() ?? ""} ${n.myRoles().join(" ")}`),
  };
  return {
    text,
    item: (item: Thing) => (
      <Show when={mentionOf(o, n, item)}>
        {(how) => <span class="mentioned" data-mentioned={how()} hidden />}
      </Show>
    ),
  };
}

export interface MentionSuggestNeeds {
  /** People whose handle or name starts with what's typed, as the viewer may read them. */
  people: (prefix: string) => Promise<readonly { handle: string; name: string }[]>;
  /** Role names in the space drawn. */
  roles: () => readonly string[];
}

const insert = (text: string) => (view: EditorView, from: number, to: number) => {
  view.dispatch({ changes: { from, to, insert: `${text} ` }, selection: { anchor: from + text.length + 1 } });
};

/** Suggestions after `@`: people, then the space's roles, then the words for everyone. */
export function mentionSuggest(o: MentionsOptions, n: MentionSuggestNeeds): Suggest {
  return async (read, pos) => {
    const before = read(Math.max(0, pos - 40), pos);
    const m = /(?:^|[^\w.])@([\w.]*)$/.exec(before);
    if (m === null) return undefined;
    const typed = (m[1] ?? "").toLowerCase();
    const from = pos - typed.length - 1;
    const people = (await n.people(typed)).map((p) => ({ label: `@${p.handle}`, detail: p.name, apply: insert(`@${p.handle}`) }));
    const roles = o.roles ? n.roles().filter((r) => r.toLowerCase().startsWith(typed)).map((r) => ({ label: `@${r}`, detail: "role", apply: insert(`@${r}`) })) : [];
    const everyone = o.broadcast.filter((b) => b.startsWith(typed)).map((b) => ({ label: `@${b}`, detail: "everyone here", apply: insert(`@${b}`) }));
    const options = [...people, ...roles, ...everyone];
    return options.length === 0 ? undefined : { from, to: pos, options };
  };
}
