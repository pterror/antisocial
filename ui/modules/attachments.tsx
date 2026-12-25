/**
 * The files sent with an item: images and video drawn in place, sounds with their own controls, any
 * other file as a card with its name, size and a download. A file whose bytes haven't all arrived is
 * drawn as such, never as broken media.
 *
 * How a file plays and how pictures sit together aren't this module's: players (a video's, a voice
 * message's) and an arrangement (a carousel) are handed to it, and it draws each file with the first
 * player that takes it, else as the browser draws that kind of file.
 */
import { createMemo, For, Show, untrack, type JSX } from "solid-js";
import type { Json, Key, Row } from "../../client/index.ts";
import { opt, options } from "../../public/space/options.ts";
import { formatSize } from "../attach.tsx";
import { called, parts } from "../item.ts";

export const attachmentsOptions = options({
  /** Images and video side by side in a grid (a timeline's 2×2), or each at its own size, one under another (a chat's). */
  layout: opt.choice(["grid", "stack"] as const, "stack"),
  /** A mark on images and video that carry a description, opening it, as microblogs show "ALT". */
  altBadge: opt.bool(false),
  /** Pressing a picture twice likes the item it's in. */
  twiceLikes: opt.bool(false),
});

export type AttachmentsOptions = ReturnType<typeof attachmentsOptions.decode>;

export interface File {
  id: Key;
  name: string;
  type: string;
  /** In bytes. */
  size: number;
  alt: string;
  /** Whether its bytes are all there. */
  ready: boolean;
  /** In pixels, for an image or a video. */
  width: number | null;
  height: number | null;
  /** In seconds, for a video or a sound. */
  duration: number | null;
  /** A frame standing for a video until it plays. */
  poster: Key | null;
  /** How loud a sound is along its length, each from 0 to 1. */
  waveform: readonly number[] | null;
}

/** A way to draw a file in place, or null where it doesn't draw that kind of file. `a` reads the file as it is now; `src` is where a file's bytes are served. */
export type Player = (a: () => File, src: (file: Key) => string) => JSX.Element | null;

/** One picture or video, drawn by `view`, for an arrangement to place among the others. */
export interface Slide {
  key: Key;
  width: number | null;
  height: number | null;
  video: boolean;
  view: () => JSX.Element;
}

/** How an item's pictures and videos sit together (a carousel stepping through them). */
export type Slides = (slides: readonly Slide[]) => JSX.Element;

export interface AttachmentsNeeds {
  /** Where a file's bytes are served. */
  src: (file: Key) => string;
  /** Tried in order on each file; the first that draws it does. */
  players: readonly Player[];
  /** Places the pictures and videos; none: the options' layout. */
  slides: Slides | null;
  /** Likes the item, if it isn't already; null where nothing here can. */
  like: ((row: Row) => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function attachments(o: AttachmentsOptions, n: AttachmentsNeeds) {
  return { item: (row: Row) => <Attachments o={o} n={n} row={row} /> };
}

const visual = (a: { type: string }): boolean => a.type.startsWith("image/") || a.type.startsWith("video/");

const positive = (v: Json | undefined): number | null => (typeof v === "number" && v > 0 ? v : null);
const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");

/** The files sent with an item, in their order. */
export function filesOf(row: Row): File[] {
  return parts(row.item).flatMap(({ thing, item }) => {
    const m = item?.is?.media;
    if (m === undefined) return [];
    const type = text(m.type);
    const size = positive(m.size) ?? 0;
    const waveform = Array.isArray(m.waveform) ? m.waveform.filter((x): x is number => typeof x === "number") : [];
    return [{
      id: thing,
      name: called(item) || (type.split("/")[0] ?? "") || "file",
      type,
      size,
      alt: text(m.alt),
      ready: size > 0 && m.arrived === size,
      width: positive(m.width),
      height: positive(m.height),
      duration: positive(m.seconds),
      poster: typeof m.poster === "string" ? m.poster : null,
      waveform: waveform.length === 0 ? null : waveform,
    }];
  });
}

/** The first player that draws the file, made under the caller's owner. */
function played(n: AttachmentsNeeds, a: () => File): JSX.Element | null {
  for (const p of n.players) {
    const drawn = p(a, n.src);
    if (drawn !== null) return drawn;
  }
  return null;
}

const same = (a: readonly Key[], b: readonly Key[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function Attachments(props: { o: AttachmentsOptions; n: AttachmentsNeeds; row: Row }) {
  const { n } = props;
  const all = createMemo(() => filesOf(props.row));
  // Drawn by key, so a file keeps its element (a video keeps playing) while the item around it changes.
  const media = createMemo(() => all().filter(visual).map((a) => a.id), [], { equals: same });
  const files = createMemo(() => all().filter((a) => !visual(a)).map((a) => a.id), [], { equals: same });
  const file = (id: Key) => () => all().find((a) => a.id === id);
  const { like } = n;
  const twice = props.o.twiceLikes && like !== null ? () => { like(props.row); } : undefined;
  const slides = (): Slide[] =>
    all().filter(visual).map((a) => ({ key: a.id, width: a.width, height: a.height, video: a.type.startsWith("video/"), view: () => <Media o={props.o} n={n} a={file(a.id)} twice={twice} /> }));
  return (
    <Show when={all().length > 0}>
      <div class="attachments" data-layout={props.o.layout} data-count={media().length}>
        <Show when={media().length > 0}>
          <Show
            when={n.slides}
            fallback={
              <div class="attachments-media">
                <For each={media()}>{(id) => <Media o={props.o} n={n} a={file(id)} twice={twice} />}</For>
              </div>
            }
          >
            {(arrange) => {
              media();
              return untrack(() => arrange()(slides()));
            }}
          </Show>
        </Show>
        <For each={files()}>{(id) => <Other n={n} a={file(id)} />}</For>
      </div>
    </Show>
  );
}

/** `a` reads the file as it is now; it's there for as long as the row is drawn. */
type Current = () => File | undefined;

function Media(props: { o: AttachmentsOptions; n: AttachmentsNeeds; a: Current; twice: (() => void) | undefined }) {
  const { n } = props;
  return (
    <Show when={props.a()} keyed={false}>
      {(a) => (
        <figure class="attachment" data-type={a().type.split("/")[0]} data-state={a().ready ? undefined : "missing"} style={a().width !== null && a().height !== null ? { "--media-shape": `${String(a().width)} / ${String(a().height)}` } : undefined}>
          <Show when={a().ready} fallback={<span class="attachment-missing">{a().name} isn't here yet</span>}>
            {untrack(
              () =>
                played(n, a) ??
                (a().type.startsWith("video/") ? (
                  <video class="attachment-video" src={n.src(a().id)} poster={posterOf(n, a())} width={a().width ?? undefined} height={a().height ?? undefined} controls playsinline preload="metadata" aria-label={a().alt === "" ? a().name : a().alt} />
                ) : (
                  <img class="attachment-image" src={n.src(a().id)} alt={a().alt} width={a().width ?? undefined} height={a().height ?? undefined} loading="lazy" onDblClick={() => props.twice?.()} />
                )),
            )}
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

const posterOf = (n: AttachmentsNeeds, a: File): string | undefined => (a.poster === null ? undefined : n.src(a.poster));

function Other(props: { n: AttachmentsNeeds; a: Current }) {
  const { n } = props;
  return (
    <Show when={props.a()} keyed={false}>
      {(a) => (
        <Show when={a().ready ? untrack(() => played(n, a)) : null} fallback={<Card n={n} a={a} />}>
          {(drawn) => drawn()}
        </Show>
      )}
    </Show>
  );
}

function Card(props: { n: AttachmentsNeeds; a: () => File }) {
  const { n } = props;
  const a = () => props.a();
  return (
    <div class="attachment-file" data-type={a().type.split("/")[0]} data-state={a().ready ? undefined : "missing"}>
      <Show when={a().ready && a().type.startsWith("audio/")}>
        <audio class="attachment-audio" src={n.src(a().id)} controls preload="metadata" aria-label={a().name} />
      </Show>
      <span class="attachment-icon">{n.icon("file")}</span>
      <span class="attachment-about">
        <Show when={a().ready} fallback={<span class="attachment-name">{a().name}</span>}>
          <a class="attachment-name" href={n.src(a().id)} download={a().name}>
            {a().name}
          </a>
        </Show>
        <span class="attachment-size">{a().ready ? formatSize(a().size) : `${formatSize(a().size)}, isn't here yet`}</span>
      </span>
      <Show when={a().ready}>
        <a class="attachment-download" href={n.src(a().id)} download={a().name}>
          {n.icon("download", `Download ${a().name}`)}
        </a>
      </Show>
    </div>
  );
}
