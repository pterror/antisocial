/**
 * Emoji: every Unicode emoji, found by name and shortcode, and a space's own (custom emoji: a picture
 * with a name, an item of kind `emoji` born in the space, so its readers get it). `:name:` in text is
 * drawn as the space's picture of that name; reacting with one marks `:name:`. Placed in the layout
 * it is the space's emoji settings (add, name, remove); placed inside items it draws custom emoji in
 * their words. The writers' suggestions and the pickers' sets are handed on by the wiring.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { EditorView } from "@codemirror/view";
import type { Action, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import type { Thing } from "../../things.ts";
import type { Suggest } from "../../text/editor.tsx";
import type { Overlay } from "../../text/reader.tsx";
import { findEmoji, NAME, written, type CustomEmoji } from "../../emoji/emoji.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { watchOf } from "../heard.ts";
import { Modal } from "../surface.tsx";
import { opt, options, type Obj } from "../options.ts";

export const emojiOptions = options({
  title: opt.text("Emoji"),
  /** How many of the space's own a space may have; 0 for none. */
  most: opt.int(50),
});

export type EmojiOptions = ReturnType<typeof emojiOptions.decode>;
export const decodeEmoji = (o: Obj): EmojiOptions => emojiOptions.decode(o);

export interface EmojiNeeds {
  /** The space's own emoji, as the viewer reads them. */
  custom: () => readonly CustomEmoji[];
  space: () => string;
  act: (action: Action) => Promise<Outcome>;
  isOpen: () => boolean;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** The space's own emoji among a space's items: those of kind `emoji` with a name and a picture. */
export function customIn(items: readonly Thing[], blob: (scope: string, prop: string) => string): CustomEmoji[] {
  return items.flatMap((t) => (t.typed?.kind === "emoji" && t.typed.image !== null && NAME.test(t.typed.name) ? [{ id: t.id, name: t.typed.name, src: blob(t.id, "image") }] : []));
}

export function emoji(o: EmojiOptions, n: EmojiNeeds) {
  const text: Overlay = {
    ranges: (from, to, asked) => {
      const words = asked.read(from, to);
      const byName = new Map(n.custom().map((e) => [e.name, e]));
      return [...words.matchAll(/:([\w-]{2,32}):/g)].flatMap((m) => {
        const e = byName.get(m[1] ?? "");
        return e === undefined ? [] : [{ from: from + m.index, to: from + m.index + m[0].length, class: "custom-emoji", attributes: { style: `--emoji-src: url("${e.src}")`, title: m[0], role: "img", "aria-label": m[0] } }];
      });
    },
    watch: watchOf(() => n.custom().map((e) => `${e.name} ${e.src}`).join(" ")),
  };
  return {
    text,
    draw: () => (
      <Show when={n.isOpen()}>
        <Settings o={o} n={n} />
      </Show>
    ),
  };
}

/** The shortcode an emoji is offered under: the one starting with what was typed, else its first, else its name. */
const shortcodeOf = (e: readonly [string, string, number, string], typed: string): string => {
  const words = e[3].split(" ").filter((w) => w !== "");
  return words.find((w) => w.startsWith(typed.toLowerCase())) ?? words[0] ?? e[1].replace(/\s+/g, "_");
};

const insert = (text: string) => (view: EditorView, from: number, to: number) => {
  view.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
};

/** Suggestions after `:` and two letters: the space's own emoji, then Unicode's, chosen in their place. */
export function emojiSuggest(custom: () => readonly CustomEmoji[]): Suggest {
  return (read, pos) => {
    const m = /(?:^|\s):([\w-]{2,})$/.exec(read(Math.max(0, pos - 34), pos));
    if (m === null) return undefined;
    const typed = m[1] ?? "";
    const from = pos - typed.length - 1;
    const found = findEmoji(typed, custom());
    const options = [
      ...found.custom.slice(0, 8).map((e) => ({ label: written(e.name), detail: "this space", apply: insert(`${written(e.name)} `) })),
      // Labelled as typed, `:shortcode:`, since the editor matches what's typed against labels.
      ...found.unicode.slice(0, 12).map((e) => ({ label: `:${shortcodeOf(e, typed)}:`, detail: e[0], apply: insert(e[0]) })),
    ];
    return options.length === 0 ? undefined : { from, to: pos, options };
  };
}

function Settings(props: { o: EmojiOptions; n: EmojiNeeds }) {
  const { o, n } = props;
  const [name, setName] = createSignal("");
  const adding = useFailure();
  const removing = useFailure();
  let file: HTMLInputElement | undefined;
  const add = async (): Promise<Outcome> => {
    const picked = file?.files?.[0];
    const want = name().trim();
    if (picked === undefined) return { ok: false, reason: "Choose a picture first." };
    if (!NAME.test(want)) return { ok: false, reason: "A name is 2 to 32 letters, digits, _ or -." };
    if (n.custom().some((e) => e.name === want)) return { ok: false, reason: `There's already an emoji called ${written(want)} here.` };
    if (n.custom().length >= o.most) return { ok: false, reason: `This space has room for ${String(o.most)} emoji.` };
    const made = await n.act(make("emoji", { in: n.space(), props: { name: want }, readers: [`read@${n.space()}`] }));
    if (!made.ok) return made;
    if (made.made === undefined) return { ok: false, reason: "The node made nothing." };
    const bytes = new Uint8Array(await picked.arrayBuffer());
    let binary = "";
    for (const b of bytes) binary += String.fromCharCode(b);
    const attached = await n.act({ do: "attach", scope: made.made, prop: "image", base64: btoa(binary), type: picked.type || "image/png" });
    if (attached.ok) {
      setName("");
      if (file !== undefined) file.value = "";
    }
    return attached;
  };
  return (
    <Modal label={o.title} class="emoji-settings" onClose={n.close}>
      <div class="emoji-settings-body">
        <h2>{o.title}</h2>
        <p class="settings-note">Pictures anyone here can use by name, in messages and as reactions. Up to {o.most}.</p>
        <form class="emoji-add" onSubmit={(e) => { e.preventDefault(); void adding.attempt(add()); }}>
          <label class="identity-field">
            <span class="identity-label">Picture</span>
            <input ref={file} type="file" accept="image/png,image/gif,image/webp,image/svg+xml,image/jpeg" />
          </label>
          <label class="identity-field">
            <span class="identity-label">Name</span>
            <input value={name()} maxLength={32} placeholder="frog_dance" onInput={(e) => setName(e.currentTarget.value)} />
          </label>
          <button type="submit" class="primary">
            Add emoji
          </button>
          <Failed reason={adding.failed()} />
        </form>
        <ul class="emoji-list" aria-label="This space's emoji">
          <For each={n.custom()}>
            {(e) => (
              <li class="emoji-row">
                <img class="emoji-image" src={e.src} alt={written(e.name)} />
                <code class="emoji-name">{written(e.name)}</code>
                <button type="button" onClick={() => { void removing.attempt(n.act({ do: "relate", scope: n.space(), rel: "hides", to: e.id })); }}>
                  Remove
                </button>
              </li>
            )}
          </For>
        </ul>
        <Failed reason={removing.failed()} />
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </div>
    </Modal>
  );
}
