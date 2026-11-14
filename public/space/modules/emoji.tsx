/**
 * Emoji: every Unicode emoji, found by name and shortcode, and a space's own (custom emoji: a picture
 * with a name, an item of kind `emoji` born in the space, so its readers get it). `:name:` in text is
 * drawn as the space's picture of that name; reacting with one marks `:name:`. The module draws
 * custom emoji over every item's words; `emojiSettings` is the space's emoji page (upload, name,
 * who uploaded, rename, remove, slots left), drawn wherever the space's settings put it. The writers'
 * suggestions and the pickers' sets are handed on by the wiring.
 *
 * Removing one is the space hiding it (`hides`): the core deletes nothing (AG-5), so the item and its
 * picture stay, and anyone holding them can still read them; it is no longer listed, offered or drawn.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { EditorView } from "@codemirror/view";
import type { Action, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import type { Thing } from "../../things.ts";
import type { Suggest } from "../../text/editor.tsx";
import type { Overlay } from "../../text/reader.tsx";
import { findEmoji, NAME, written, type CustomEmoji } from "../../emoji/emoji.ts";
import { Avatar } from "../../common.tsx";
import { Failed, useFailure } from "../../failure.tsx";
import { watchOf } from "../heard.ts";
import { opt, options, type Obj } from "../options.ts";

export const emojiOptions = options({
  title: opt.text("Emoji"),
  /** How many of the space's own a space may have; 0 for none. */
  most: opt.int(50),
  /** Under the title; `{most}` is how many it may have. */
  intro: opt.text("Add up to {most} custom emoji that anyone can use in this server."),
  requirements: opt.texts(["File type: JPEG, PNG, GIF, WEBP", "Recommended file size: 256 KB", "Recommended dimensions: 128x128", "Naming: Emoji names must be at least 2 characters long and can only contain alphanumeric characters, underscores and dashes"]),
  upload: opt.text("Upload Emoji"),
  /** Over the list; `{left}` is how many more fit. */
  slots: opt.text("{left} slots available"),
  /** The largest picture taken, in bytes. */
  maxBytes: opt.int(256 * 1024),
});

export type EmojiOptions = ReturnType<typeof emojiOptions.decode>;
export const decodeEmoji = (o: Obj): EmojiOptions => emojiOptions.decode(o);

export interface EmojiNeeds {
  /** The space's own emoji, as the viewer reads them. */
  custom: () => readonly CustomEmoji[];
}

export interface EmojiSettingsNeeds extends EmojiNeeds {
  space: () => string;
  act: (action: Action) => Promise<Outcome>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** The space's own emoji among a space's items: those of kind `emoji` with a name and a picture (its `image` blob). */
export function customIn(items: readonly Thing[], blob: (scope: string, prop: string) => string): CustomEmoji[] {
  return items.flatMap((t) => {
    const name = t.props?.name;
    const image = t.props?.image;
    const pictured = typeof image === "object" && image !== null && !Array.isArray(image) && typeof image.blob === "string";
    return t.kind === "emoji" && pictured && typeof name === "string" && NAME.test(name) ? [{ id: t.id, name, src: blob(t.id, "image"), ...(t.owner === undefined ? {} : { by: { id: t.owner.id, name: t.owner.name } }) }] : [];
  });
}

export function emoji(_o: EmojiOptions, n: EmojiNeeds) {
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
  return { text };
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

/**
 * The name an uploaded picture gets: its file's name without the extension, every character a
 * name can't hold made `_`, at most 32 long, and numbered after the first if it's taken.
 */
export function nameFromFile(file: string, taken: readonly string[]): string {
  const base = file.replace(/\.[^.]*$/, "").replace(/[^\w-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 32);
  const stem = base.length >= 2 ? base : `emoji${base}`;
  if (!taken.includes(stem)) return stem;
  for (let i = 2; ; i++) {
    const n = `${stem.slice(0, 32 - String(i).length - 1)}_${String(i)}`;
    if (!taken.includes(n)) return n;
  }
}

const base64 = async (file: Blob): Promise<string> => {
  let binary = "";
  for (const b of new Uint8Array(await file.arrayBuffer())) binary += String.fromCharCode(b);
  return btoa(binary);
};

/** Uploads a picture as one of the space's own emoji, named from its file. */
export async function uploadEmoji(o: EmojiOptions, n: EmojiSettingsNeeds, file: File): Promise<Outcome> {
  if (n.custom().length >= o.most) return { ok: false, reason: `This space has room for ${String(o.most)} emoji.` };
  if (!file.type.startsWith("image/")) return { ok: false, reason: "An emoji is a picture: choose an image file." };
  if (file.size > o.maxBytes) return { ok: false, reason: `That picture is larger than ${String(Math.round(o.maxBytes / 1024))} KB.` };
  const name = nameFromFile(file.name, n.custom().map((e) => e.name));
  const made = await n.act(make("emoji", { in: n.space(), props: { name }, readers: [`read@${n.space()}`] }));
  if (!made.ok) return made;
  if (made.made === undefined) return { ok: false, reason: "The node made nothing." };
  return n.act({ do: "attach", scope: made.made, prop: "image", base64: await base64(file), type: file.type });
}

/** Renames one of the space's own emoji; a name another has, or one a name can't be, is refused. */
export function renameEmoji(n: EmojiSettingsNeeds, e: CustomEmoji, to: string): Promise<Outcome> {
  const want = to.trim().replace(/^:|:$/g, "");
  if (want === e.name) return Promise.resolve({ ok: true });
  if (!NAME.test(want)) return Promise.resolve({ ok: false, reason: "A name is 2 to 32 letters, digits, _ or -." });
  if (n.custom().some((x) => x.name === want)) return Promise.resolve({ ok: false, reason: `There's already an emoji called ${written(want)} here.` });
  return n.act({ do: "set", scope: e.id, prop: "name", value: want });
}

/** The space's emoji page, as a chat platform's server settings have it. */
export function emojiSettings(o: EmojiOptions, n: EmojiSettingsNeeds): () => JSX.Element {
  return () => <Settings o={o} n={n} />;
}

function Settings(props: { o: EmojiOptions; n: EmojiSettingsNeeds }) {
  const { o, n } = props;
  const uploading = useFailure();
  const changing = useFailure();
  const [busy, setBusy] = createSignal(false);
  let file!: HTMLInputElement;
  const left = () => Math.max(0, o.most - n.custom().length);
  return (
    <div class="emoji-settings">
      <h1>{o.title}</h1>
      <p class="settings-note">{o.intro.replace("{most}", String(o.most))}</p>
      <Show when={o.requirements.length > 0}>
        <section class="emoji-requirements">
          <h2>Upload requirements</h2>
          <ul>
            <For each={o.requirements}>{(r) => <li>{r}</li>}</For>
          </ul>
        </section>
      </Show>
      <input
        ref={file}
        class="emoji-file"
        type="file"
        hidden
        accept="image/png,image/gif,image/webp,image/svg+xml,image/jpeg"
        onChange={(e) => {
          const picked = e.currentTarget.files?.[0];
          e.currentTarget.value = "";
          if (picked === undefined) return;
          setBusy(true);
          void uploading.attempt(uploadEmoji(o, n, picked)).finally(() => setBusy(false));
        }}
      />
      <button type="button" class="primary emoji-upload" disabled={busy() || left() === 0} onClick={() => { file.click(); }}>
        {o.upload}
      </button>
      <Failed reason={uploading.failed()} />
      <h2 class="emoji-slots">
        {o.title} — {o.slots.replace("{left}", String(left()))}
      </h2>
      <table class="emoji-table">
        <thead>
          <tr>
            <th scope="col">Image</th>
            <th scope="col">Name</th>
            <th scope="col">Uploaded By</th>
            <th scope="col">
              <span class="visually-hidden">Remove</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <For each={n.custom()}>
            {(e) => (
              <tr class="emoji-row" data-emoji={e.name}>
                <td>
                  <img class="emoji-image" src={e.src} alt={written(e.name)} />
                </td>
                <td>
                  <input
                    class="emoji-name"
                    value={e.name}
                    maxLength={32}
                    aria-label={`Name of ${written(e.name)}`}
                    onChange={(ev) => {
                      const field = ev.currentTarget;
                      void changing.attempt(renameEmoji(n, e, field.value)).then((r) => {
                        if (!r.ok) field.value = e.name;
                      });
                    }}
                  />
                </td>
                <td class="emoji-by">
                  <Show when={e.by}>
                    {(b) => (
                      <>
                        <Avatar id={b().id} name={b().name} size={24} /> {b().name}
                      </>
                    )}
                  </Show>
                </td>
                <td>
                  <button type="button" class="emoji-remove" aria-label={`Remove ${written(e.name)}`} onClick={() => { void changing.attempt(n.act({ do: "relate", scope: n.space(), rel: "hides", to: e.id })); }}>
                    {n.icon("close")}
                  </button>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <Failed reason={changing.failed()} />
    </div>
  );
}
