/**
 * Files chosen to go with what's being written, and their uploads once it's sent. An item declares
 * its attachments when it's made (`attachments`: each file's prop, name, type, size and alt text), so
 * the files are attached to an item that exists; each upload's progress, and its failure with a way
 * to try again, is said in the tray beside the composer that sent it.
 */
import { createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import type { Json, Outcome } from "../../src/actions.ts";

/** Which files a composer takes: none, images and video, or any file. */
export type Accepts = "none" | "media" | "files";

/** What a file is, as measured: pixels, seconds, and a frame of a video as an image. */
export interface Measured {
  width?: number;
  height?: number;
  duration?: number;
  poster?: Blob;
}

export interface UploadNeeds {
  upload: (scope: string, prop: string, file: Blob, progress: (sent: number, total: number) => void) => Promise<Outcome>;
  /** What a chosen file is (its size in pixels, its length in seconds, a frame of a video), measured before it's sent; what can't be measured is left out. */
  probe: (file: File) => Promise<Measured>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

interface Chosen {
  key: number;
  file: File;
  alt: string;
  /** A local address showing a chosen image before it's sent; let go once it's no longer chosen. */
  thumb: string | null;
  /** What's declared about it besides its name, type, size and words: measured once chosen, or given by whatever made it. */
  about: Record<string, Json>;
  /** A frame standing for a video until it plays, attached beside it. */
  poster: Blob | null;
  /** Whether what it is has been measured (or needn't be), so it can be sent with all that's declared about it. */
  measured: boolean;
}

interface Sending {
  key: number;
  file: File;
  poster: Blob | null;
  scope: string;
  prop: string;
  sent: number;
  failed: string | null;
}

export interface Tray {
  /** The files chosen for the next send, as the item declares them. */
  declared: () => Json[];
  /** Whether anything is chosen, which is content enough to send without words. */
  any: () => boolean;
  /** Why what's chosen can't be sent yet (a video still being measured), or null. */
  waiting: () => string | null;
  /** Chooses a file made in the page (a recording) with what's declared about it; it goes with the next send as any chosen file does. */
  add: (file: File, about: Record<string, Json>) => void;
  /** Starts uploading what was chosen into the item just made, and clears the choice. */
  sendInto: (scope: string) => void;
  /** The button that chooses files, with `words` beside its icon where given (an entry in a menu), and the tray of chosen and uploading ones. */
  Choose: (words?: string) => JSX.Element;
  View: () => JSX.Element;
}

export const ACCEPT: Readonly<Record<Exclude<Accepts, "none">, string>> = { media: "image/*,video/*", files: "" };

export const formatSize = (n: number): string => (n < 1024 ? `${String(n)} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

let keys = 0;

/** The blob prop holding the frame that stands for the video attached as `prop`. */
export const posterProp = (prop: string): string => `${prop}:poster`;

/** What a probe measured, as an attachment declares it: whole pixels, seconds to the hundredth. */
function declaredOf(p: Measured): Record<string, Json> {
  const out: Record<string, Json> = {};
  if (p.width !== undefined && p.height !== undefined && p.width > 0 && p.height > 0) Object.assign(out, { width: Math.round(p.width), height: Math.round(p.height) });
  if (p.duration !== undefined && Number.isFinite(p.duration)) out.duration = Math.round(p.duration * 100) / 100;
  return out;
}

/** A file's media type without its parameters, as attachments declare it. */
export const mediaType = (f: Blob): string => {
  const t = f.type.split(";")[0]?.trim() ?? "";
  return t === "" ? "application/octet-stream" : t;
};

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
    const added = fits.slice(0, room).map((file): Chosen => ({ key: ++keys, file, alt: "", thumb: file.type.startsWith("image/") ? URL.createObjectURL(file) : null, about: {}, poster: null, measured: false }));
    setChosen([...chosen(), ...added]);
    if (input) input.value = "";
    for (const c of added) {
      void n.probe(c.file).catch(() => ({})).then((p: Measured) => {
        const poster = p.poster ?? null;
        setChosen(chosen().map((x) => (x.key === c.key ? { ...x, about: { ...declaredOf(p), ...x.about }, poster, thumb: x.thumb ?? (poster === null ? null : URL.createObjectURL(poster)), measured: true } : x)));
      });
    }
  };

  const unchoose = (keep: (c: Chosen) => boolean) => {
    for (const c of chosen()) if (!keep(c) && c.thumb !== null) URL.revokeObjectURL(c.thumb);
    setChosen(chosen().filter(keep));
  };
  onCleanup(() => { unchoose(() => false); });

  const start = (s: Sending) => {
    const update = (patch: Partial<Sending>) => {
      setSending(sending().map((x) => (x.key === s.key ? { ...x, ...patch } : x)));
    };
    update({ sent: 0, failed: null });
    void n
      .upload(s.scope, s.prop, s.file, (sent) => { update({ sent }); })
      .then((out) => (out.ok && s.poster !== null ? n.upload(s.scope, posterProp(s.prop), s.poster, () => undefined) : out))
      .then((out) => {
        if (out.ok) setSending(sending().filter((x) => x.key !== s.key));
        else update({ failed: out.reason });
      });
  };

  return {
    declared: () =>
      chosen().map((c, i): Json => {
        const prop = `file:${String(i)}`;
        return { ...c.about, prop, name: c.file.name, type: mediaType(c.file), size: c.file.size, alt: c.alt, ...(c.poster === null ? {} : { poster: posterProp(prop) }) };
      }),
    any: () => chosen().length > 0,
    waiting: () => (chosen().some((c) => !c.measured) ? "Getting the files ready…" : null),
    add: (file, about) => {
      setRefused(null);
      if (chosen().length >= o.max) setRefused(`Up to ${String(o.max)} ${o.max === 1 ? "file" : "files"} can go with one post.`);
      else setChosen([...chosen(), { key: ++keys, file, alt: "", thumb: null, about, poster: null, measured: true }]);
    },
    sendInto: (scope) => {
      const now = chosen().map((c, i): Sending => ({ key: c.key, file: c.file, poster: c.poster, scope, prop: `file:${String(i)}`, sent: 0, failed: null }));
      unchoose(() => false);
      setSending([...sending(), ...now]);
      for (const s of now) start(s);
    },
    Choose: (words) => (
      <label class="attach-choose" data-full={chosen().length >= o.max ? "" : undefined}>
        {o.accepts === "media" ? n.icon("image", words === undefined ? "Add photos or video" : undefined) : words === undefined ? n.icon("add", "Upload a file") : n.icon("upload")}
        {words === undefined ? null : <span class="attach-choose-words">{words}</span>}
        <input ref={input} type="file" class="attach-input" multiple={o.max > 1} accept={ACCEPT[o.accepts]} disabled={chosen().length >= o.max} onChange={(e) => { pick(e.currentTarget.files); }} />
      </label>
    ),
    View: () => (
      <Show when={chosen().length > 0 || sending().length > 0 || refused() !== null}>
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
                <li class="attach-file" data-state={s.failed === null ? "uploading" : "failed"}>
                  <span class="attach-name">{s.file.name}</span>
                  <Show
                    when={s.failed}
                    fallback={
                      <progress class="attach-progress" max={s.file.size || 1} value={s.sent} aria-label={`Uploading ${s.file.name}`}>
                        {formatSize(s.sent)} of {formatSize(s.file.size)}
                      </progress>
                    }
                  >
                    {(why) => (
                      <>
                        <span class="problem" role="alert" data-failed="">
                          {why()}
                        </span>
                        <button type="button" class="attach-retry" onClick={() => { start(s); }}>
                          Try again
                        </button>
                        <button type="button" class="attach-remove" onClick={() => { setSending(sending().filter((x) => x.key !== s.key)); }}>
                          {n.icon("close", `Stop trying ${s.file.name}`)}
                        </button>
                      </>
                    )}
                  </Show>
                </li>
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
