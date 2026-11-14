/**
 * The files attached to an item: images and video drawn in place, sounds with their own controls,
 * any other file as a card with its name, size and a download. A file the item declares whose bytes
 * haven't arrived (still uploading, or the upload failed) is drawn as such, never as broken media.
 *
 * How a file plays and how pictures sit together aren't this module's: players (a video's, a voice
 * message's) and an arrangement (a carousel) are handed to it, and it draws each file with the first
 * player that takes it, else as the browser draws that kind of file.
 */
import { createMemo, For, Show, untrack, type JSX } from "solid-js";
import type { Attachment } from "../../../src/kinds.ts";
import type { Thing } from "../../things.ts";
import { formatSize, posterProp } from "../attach.tsx";
import { opt, options, type Obj } from "../options.ts";

export interface AttachmentsOptions {
  /** Images and video side by side in a grid (a timeline's 2×2), or each at its own size, one under another (a chat's). */
  layout: "grid" | "stack";
  /** A mark on images and video that carry a description, opening it, as microblogs show "ALT". */
  altBadge: boolean;
}

export const attachmentsOptions = options({
  layout: opt.choice(["grid", "stack"] as const, "stack"),
  altBadge: opt.bool(false),
});

export const decodeAttachments = (o: Obj): AttachmentsOptions => attachmentsOptions.decode(o);

/** An attached file with what its item declares about it beyond its name and type, each where it was measured. */
export interface Shown extends Attachment {
  /** In pixels, for an image or a video. */
  width: number | null;
  height: number | null;
  /** In seconds, for a video or a sound. */
  duration: number | null;
  /** The blob prop of a frame standing for a video until it plays, where its bytes have arrived. */
  poster: string | null;
  /** How loud a sound is along its length, each from 0 to 1 (a voice message's). */
  waveform: number[] | null;
}

/** A way to draw a file in place, or null where it doesn't draw that kind of file. `a` reads the file as it is now (a frame arriving after it); `src` is where a blob prop of its item is served. */
export type Player = (a: () => Shown, src: (prop: string) => string) => JSX.Element | null;

/** One picture or video, drawn by `view`, for an arrangement to place among the others. */
export interface Slide {
  key: string;
  width: number | null;
  height: number | null;
  video: boolean;
  view: () => JSX.Element;
}

/** How an item's pictures and videos sit together (a carousel stepping through them). */
export type Arrange = (slides: readonly Slide[]) => JSX.Element;

export interface AttachmentsNeeds {
  /** Where an attached file's bytes are served, under its own name, to show (`download` false) or to save. */
  file: (item: string, prop: string, name: string, download: boolean) => string;
  /** Where any blob prop of an item is served (a video's frame). */
  blob: (item: string, prop: string) => string;
  /** Tried in order on each file; the first that draws it does. */
  players: readonly Player[];
  /** Places the pictures and videos; none: the options' layout. */
  arrange: Arrange | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function attachments(o: AttachmentsOptions, n: AttachmentsNeeds) {
  return { item: (item: Thing) => <Attachments o={o} n={n} item={item} /> };
}

export const visual = (a: { type: string }): boolean => a.type.startsWith("image/") || a.type.startsWith("video/");

const count = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** A waveform as declared: base64 of one byte per step (0 to 255), or a list of numbers from 0 to 1. */
export function waveformOf(v: unknown): number[] | null {
  if (Array.isArray(v)) {
    const out = v.filter((x): x is number => typeof x === "number" && Number.isFinite(x)).map((x) => Math.min(1, Math.max(0, x)));
    return out.length > 0 ? out : null;
  }
  if (typeof v !== "string" || v === "") return null;
  try {
    const bytes = atob(v);
    return Array.from({ length: bytes.length }, (_, i) => bytes.charCodeAt(i) / 255);
  } catch {
    return null;
  }
}

/** An item's attachments with what each declares: read from its props here, since `kinds` decodes only what every file has. */
export function shownOf(item: Thing): Shown[] {
  const files = item.typed?.kind === "message" ? item.typed.attachments : [];
  const raw = item.props?.attachments;
  const declared = new Map<string, Record<string, unknown>>();
  if (Array.isArray(raw)) for (const d of raw) if (typeof d === "object" && d !== null && !Array.isArray(d) && typeof d.prop === "string") declared.set(d.prop, d);
  const held = (prop: string) => {
    const v = item.props?.[prop];
    return typeof v === "object" && v !== null && !Array.isArray(v) && typeof v.blob === "string";
  };
  return files.map((a) => {
    const d = declared.get(a.prop) ?? {};
    const poster = typeof d.poster === "string" && d.poster === posterProp(a.prop) && held(d.poster) ? d.poster : null;
    return { ...a, width: count(d.width), height: count(d.height), duration: count(d.duration), poster, waveform: waveformOf(d.waveform) };
  });
}

/** The first player that draws the file, made under the caller's owner. */
function played(players: readonly Player[], a: () => Shown, src: (prop: string) => string): JSX.Element | null {
  for (const p of players) {
    const drawn = p(a, src);
    if (drawn !== null) return drawn;
  }
  return null;
}

function Attachments(props: { o: AttachmentsOptions; n: AttachmentsNeeds; item: Thing }) {
  const { n } = props;
  const all = createMemo(() => shownOf(props.item));
  // Rows are keyed by prop, so a file keeps its element (a video keeps playing) while the item around it changes.
  const media = createMemo(() => all().filter(visual).map((a) => a.prop), [], { equals: same });
  const files = createMemo(() => all().filter((a) => !visual(a)).map((a) => a.prop), [], { equals: same });
  const byProp = (prop: string) => () => all().find((a) => a.prop === prop);
  const slides = (): Slide[] =>
    media().flatMap((prop) => {
      const a = all().find((x) => x.prop === prop);
      return a === undefined ? [] : [{ key: prop, width: a.width, height: a.height, video: a.type.startsWith("video/"), view: () => <Media o={props.o} n={n} item={props.item} a={byProp(prop)} /> }];
    });
  return (
    <Show when={all().length > 0}>
      <div class="attachments" data-layout={props.o.layout} data-count={media().length}>
        <Show when={media().length > 0}>
          <Show
            when={n.arrange}
            fallback={
              <div class="attachments-media">
                <For each={media()}>{(prop) => <Media o={props.o} n={n} item={props.item} a={byProp(prop)} />}</For>
              </div>
            }
          >
            {(arrange) => untrack(() => arrange()(slides()))}
          </Show>
        </Show>
        <For each={files()}>{(prop) => <File n={n} item={props.item} a={byProp(prop)} />}</For>
      </div>
    </Show>
  );
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** `a` reads the file as it is now; it's there for as long as the row is drawn. */
type Row = () => Shown | undefined;

const servedBy = (n: AttachmentsNeeds, item: Thing, a: () => Shown) => (prop: string) => (prop === a().prop ? n.file(item.id, prop, a().name, false) : n.blob(item.id, prop));

function Media(props: { o: AttachmentsOptions; n: AttachmentsNeeds; item: Thing; a: Row }) {
  const { n } = props;
  return (
    <Show when={props.a()} keyed={false}>
      {(a) => (
        <figure class="attachment" data-type={a().type.split("/")[0]} data-state={a().ready ? undefined : "missing"} style={a().width !== null && a().height !== null ? { "--media-shape": `${String(a().width)} / ${String(a().height)}` } : undefined}>
          <Show when={a().ready} fallback={<span class="attachment-missing">{a().name} isn't here yet</span>}>
            {untrack(() => {
              const src = servedBy(n, props.item, a);
              return (
                played(n.players, a, src) ??
                (a().type.startsWith("video/") ? (
                  <video class="attachment-video" src={src(a().prop)} poster={a().poster === null ? undefined : src(a().poster ?? "")} width={a().width ?? undefined} height={a().height ?? undefined} controls playsinline preload="metadata" aria-label={a().alt === "" ? a().name : a().alt} />
                ) : (
                  <img class="attachment-image" src={src(a().prop)} alt={a().alt} width={a().width ?? undefined} height={a().height ?? undefined} loading="lazy" />
                ))
              );
            })}
          </Show>
          <Show when={props.o.altBadge && a().alt !== "" ? a().alt : null}>
            {(alt) => (
              <details class="attachment-alt">
                <summary>ALT</summary>
                <p>{alt()}</p>
              </details>
            )}
          </Show>
        </figure>
      )}
    </Show>
  );
}

function File(props: { n: AttachmentsNeeds; item: Thing; a: Row }) {
  const { n } = props;
  return (
    <Show when={props.a()} keyed={false}>
      {(a) => (
        <Show when={a().ready ? untrack(() => played(n.players, a, servedBy(n, props.item, a))) : null} fallback={<FileCard n={n} item={props.item} a={a} />}>
          {(drawn) => drawn()}
        </Show>
      )}
    </Show>
  );
}

function FileCard(props: { n: AttachmentsNeeds; item: Thing; a: () => Shown }) {
  const { n } = props;
  const a = () => props.a();
  return (
    <div class="attachment-file" data-type={a().type.split("/")[0]} data-state={a().ready ? undefined : "missing"}>
      <Show when={a().ready && a().type.startsWith("audio/")}>
        <audio class="attachment-audio" src={n.file(props.item.id, a().prop, a().name, false)} controls preload="metadata" aria-label={a().name} />
      </Show>
      <span class="attachment-icon">{n.icon("file")}</span>
      <span class="attachment-about">
        <Show when={a().ready} fallback={<span class="attachment-name">{a().name}</span>}>
          <a class="attachment-name" href={n.file(props.item.id, a().prop, a().name, true)} download={a().name}>
            {a().name}
          </a>
        </Show>
        <span class="attachment-size">{a().ready ? formatSize(a().size) : `${formatSize(a().size)}, isn't here yet`}</span>
      </span>
      <Show when={a().ready}>
        <a class="attachment-download" href={n.file(props.item.id, a().prop, a().name, true)} download={a().name}>
          {n.icon("download", `Download ${a().name}`)}
        </a>
      </Show>
    </div>
  );
}
