/**
 * Files chosen to go with what's being written, and how far their bytes are once it's sent. The
 * client sends those by itself, also after the page is loaded again; a file it can't send is said
 * for the whole page (`unsent.tsx`), as the composer may be long gone.
 */
import { createSignal, For, onCleanup, Show, type Accessor, type JSX } from "solid-js";
import { hashOf } from "../client/files.ts";
import type { Key } from "../client/index.ts";
import { probe } from "../public/space/probe.ts";

/** Which files a composer takes: none, images and video, or any file. */
export type Accepts = "none" | "media" | "files";

/** What a file is, as measured: pixels, seconds, and a frame of a video as an image. */
export interface Measured {
  width?: number;
  height?: number;
  duration?: number;
  /** How loud it is along the way, each from 0 to 1. */
  waveform?: number[];
  poster?: Blob;
}

/** A file as a thing is made of it. */
export interface Declared {
  file: File;
  about: Omit<Measured, "poster">;
  /** A frame of a video, to stand for it until it plays. */
  poster?: Blob;
  /** What it shows, for those who can't see it. */
  alt: string;
}

export interface UploadNeeds {
  /** How many bytes of a thing's file are sent while they are being, else null. */
  sent: (thing: Key) => number | null;
  /** Told when any of that is different. */
  watch: (fn: () => void) => () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

interface Chosen {
  key: number;
  file: File;
  alt: string;
  /** A local address showing a chosen image before it's sent; let go once it's no longer chosen. */
  thumb: string | null;
  /** Measured once chosen, or given by whatever made it. */
  about: Omit<Measured, "poster">;
  poster?: Blob;
  /** Whether what it is has been measured (or needn't be), so it can be sent with all that's declared about it. */
  measured: boolean;
}

interface Sending {
  thing: Key;
  file: File;
  sent: Accessor<number | null>;
}

export interface Tray {
  /** Has things made of the files chosen, which are then no longer chosen; the keys, or why not, with the choice left as it was. `putBack` chooses them again. */
  take: (make: (files: readonly Declared[]) => Promise<Key[]>) => Promise<{ ok: true; things: Key[]; putBack: () => void } | { ok: false; reason: string }>;
  /** Whether anything is chosen, which is content enough to send without words. */
  any: () => boolean;
  /** Why what's chosen can't be sent yet (a video still being measured), or null. */
  waiting: () => string | null;
  /** Chooses a file made in the page (a recording) with what's declared about it; it goes with the next send as any chosen file does. */
  add: (file: File, about: Declared["about"]) => void;
  /** The button that chooses files, with `words` beside its icon where given (an entry in a menu), and the tray of chosen and uploading ones. */
  Choose: (words?: string) => JSX.Element;
  View: () => JSX.Element;
}

export const ACCEPT: Readonly<Record<Exclude<Accepts, "none">, string>> = { media: "image/*,video/*", files: "" };

export const formatSize = (n: number): string => (n < 1024 ? `${String(n)} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

let keys = 0;

/** What a probe measured: whole pixels, seconds to the hundredth. */
function declaredOf(p: Measured): Declared["about"] {
  const out: Declared["about"] = {};
  if (p.width !== undefined && p.height !== undefined && p.width > 0 && p.height > 0) Object.assign(out, { width: Math.round(p.width), height: Math.round(p.height) });
  if (p.duration !== undefined && Number.isFinite(p.duration)) out.duration = Math.round(p.duration * 100) / 100;
  return out;
}

/**
 * `max`: how many files one item takes; `maxBytes`: the largest file, or null for the node's own
 * limit; `alt`: whether images and video take words for those who can't see them.
 */
export function createTray(o: { accepts: Exclude<Accepts, "none">; max: number; maxBytes: number | null; alt: boolean }, n: UploadNeeds): Tray {
  const [chosen, setChosen] = createSignal<Chosen[]>([]);
  const [sending, setSending] = createSignal<Sending[]>([]);
  const [refused, setRefused] = createSignal<string | null>(null);
  let input: HTMLInputElement | undefined;

  const visual = (f: File) => f.type.startsWith("image/") || f.type.startsWith("video/");
  const pick = (files: FileList | null) => {
    setRefused(null);
    const list = [...(files ?? [])];
    const largest = o.maxBytes ?? Infinity;
    const fits = list.filter((f) => (o.accepts === "files" || visual(f)) && f.size <= largest);
    const room = Math.max(0, o.max - chosen().length);
    if (fits.length < list.length) setRefused(list.some((f) => f.size > largest) ? `Files here can be up to ${formatSize(largest)}.` : "Only images and videos can go here.");
    else if (fits.length > room) setRefused(`Up to ${String(o.max)} ${o.max === 1 ? "file" : "files"} can go with one post.`);
    const added = fits.slice(0, room).map((file): Chosen => ({ key: ++keys, file, alt: "", thumb: file.type.startsWith("image/") ? URL.createObjectURL(file) : null, about: {}, measured: false }));
    setChosen([...chosen(), ...added]);
    if (input) input.value = "";
    for (const c of added) {
      // What it's named by is worked out while it's being looked at, so that sending needn't wait for it.
      void Promise.all([probe(c.file), hashOf(c.file).catch(() => null)]).then(([p]) => {
        const { poster } = p;
        setChosen(chosen().map((x) => (x.key === c.key ? { ...x, about: { ...declaredOf(p), ...x.about }, thumb: x.thumb ?? (poster === undefined ? null : URL.createObjectURL(poster)), ...(poster === undefined ? {} : { poster }), measured: true } : x)));
      });
    }
  };

  const unchoose = (keep: (c: Chosen) => boolean) => {
    for (const c of chosen()) if (!keep(c) && c.thumb !== null) URL.revokeObjectURL(c.thumb);
    setChosen(chosen().filter(keep));
  };
  onCleanup(() => { unchoose(() => false); });

  const [told, setTold] = createSignal(0);
  onCleanup(n.watch(() => {
    if (sending().length > 0) setTold((x) => x + 1);
  }));

  return {
    take: async (make) => {
      const now = chosen();
      if (now.length === 0) return { ok: true, things: [], putBack: () => undefined };
      let things: Key[];
      try {
        things = await make(now.map((c) => ({ file: c.file, about: c.about, alt: c.alt, ...(c.poster === undefined ? {} : { poster: c.poster }) })));
      } catch {
        return { ok: false, reason: now.length === 1 ? `“${now[0]?.file.name ?? ""}” couldn't be read.` : "One of the files couldn't be read." };
      }
      unchoose((c) => !now.includes(c));
      setSending([...sending().filter((s) => s.sent() !== null), ...now.flatMap((c, i): Sending[] => {
        const thing = things[i];
        return thing === undefined ? [] : [{ thing, file: c.file, sent: () => { told(); return n.sent(thing); } }];
      })]);
      return {
        ok: true,
        things,
        putBack: () => {
          setSending(sending().filter((s) => !things.includes(s.thing)));
          setChosen([...now.map((c) => ({ ...c, thumb: c.file.type.startsWith("image/") ? URL.createObjectURL(c.file) : c.poster === undefined ? null : URL.createObjectURL(c.poster) })), ...chosen()]);
        },
      };
    },
    any: () => chosen().length > 0,
    waiting: () => (chosen().some((c) => !c.measured) ? "Getting the files ready…" : null),
    add: (file, about) => {
      setRefused(null);
      if (chosen().length >= o.max) setRefused(`Up to ${String(o.max)} ${o.max === 1 ? "file" : "files"} can go with one post.`);
      else setChosen([...chosen(), { key: ++keys, file, alt: "", thumb: null, about, measured: true }]);
    },
    Choose: (words) => (
      <label class="attach-choose" data-full={chosen().length >= o.max ? "" : undefined}>
        {o.accepts === "media" ? n.icon("image", words === undefined ? "Add photos or video" : undefined) : words === undefined ? n.icon("add", "Upload a file") : n.icon("upload")}
        {words === undefined ? null : <span class="attach-choose-words">{words}</span>}
        <input ref={input} type="file" class="attach-input" multiple={o.max > 1} accept={ACCEPT[o.accepts]} disabled={chosen().length >= o.max} onChange={(e) => { pick(e.currentTarget.files); }} />
      </label>
    ),
    View: () => (
      <Show when={chosen().length > 0 || sending().some((s) => s.sent() !== null) || refused() !== null}>
        <div class="attach-tray">
          <ul class="attach-list" aria-label="Files to send">
            <For each={chosen()}>
              {(c) => (
                <li class="attach-file" data-state="chosen">
                  <Show when={c.thumb}>{(src) => <img class="attach-thumb" src={src()} alt="" />}</Show>
                  <span class="attach-name">{c.file.name}</span> <span class="attach-size">{formatSize(c.file.size)}</span>
                  <Show when={o.alt && visual(c.file)}>
                    <input
                      class="attach-alt"
                      aria-label={`Description of ${c.file.name}`}
                      placeholder="Describe it for people who can't see it"
                      value={c.alt}
                      onChange={(e) => {
                        const alt = e.currentTarget.value;
                        setChosen(chosen().map((x) => (x.key === c.key ? { ...x, alt } : x)));
                      }}
                    />
                  </Show>
                  <button type="button" class="attach-remove" onClick={() => { unchoose((x) => x.key !== c.key); }}>
                    {n.icon("close", `Remove ${c.file.name}`)}
                  </button>
                </li>
              )}
            </For>
          </ul>
          <ul class="attach-list" aria-label="Uploading">
            <For each={sending()}>
              {(s) => (
                <Show when={s.sent() !== null}>
                  <li class="attach-file" data-state="uploading">
                    <span class="attach-name">{s.file.name}</span>
                    <progress class="attach-progress" max={s.file.size || 1} value={s.sent() ?? 0} aria-label={`Uploading ${s.file.name}`}>
                      {formatSize(s.sent() ?? 0)} of {formatSize(s.file.size)}
                    </progress>
                  </li>
                </Show>
              )}
            </For>
          </ul>
          <Show when={refused()}>
            {(why) => (
              <span class="problem" role="alert" data-failed="">
                {why()}
              </span>
            )}
          </Show>
        </div>
      </Show>
    ),
  };
}
