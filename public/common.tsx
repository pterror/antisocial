import { createMemo, createSignal, Match, Show, Switch, type JSX } from "solid-js";
import type { Loaded } from "./space/read.ts";
import { timeAgo, type Thing } from "./things.ts";
import type { Picture } from "../src/kinds.ts";

/** Where a picture is served, or null where there's none. */
export const pictureUrl = (serve: (p: Picture) => string, p: Picture | undefined): string | null => (p === undefined ? null : serve(p));

/** A hue picked from an id, so a being or a space keeps its colour everywhere it's drawn. */
export function hueOf(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return [12, 38, 160, 200, 260, 300, 340][h % 7] ?? 200;
}

/**
 * A being's or a space's picture (`src`, where it's served), over its initial on its colour. The
 * initial shows while the picture loads or if it fails; with no picture at all, the site's default
 * (`data-picture="none"`, drawn by the stylesheet). The box is its size from the start, so nothing
 * moves when the picture arrives. Size and colour reach the stylesheet as `--avatar-size` and
 * `--avatar-hue`; `data-picture` is `none`, `loading` or `shown`. A status, where one is given, is
 * `data-presence` and a dot over the picture.
 */
export function Avatar(props: { id: string; name: string; size?: number; src?: string | null; presence?: string | null }) {
  const [loaded, setLoaded] = createSignal<string | null>(null);
  const [failed, setFailed] = createSignal<string | null>(null);
  const src = () => props.src ?? null;
  const state = () => {
    const s = src();
    return s === null || failed() === s ? "none" : loaded() === s ? "shown" : "loading";
  };
  return (
    <span class="avatar" data-picture={state()} data-presence={props.presence ?? undefined} data-morph={`avatar:${props.id}`} style={{ "--avatar-hue": String(hueOf(props.id)), "--avatar-size": `${String(props.size ?? 40)}px` }} aria-hidden="true">
      {(props.name.trim()[0] ?? "?").toUpperCase()}
      <Show when={src()} keyed>
        {(s) => (
          <img
            class="avatar-picture"
            src={s}
            alt=""
            decoding="async"
            draggable={false}
            ref={(el) => {
              // A picture already in the cache may have loaded before its load event is listened for.
              queueMicrotask(() => { if (el.complete && el.naturalWidth > 0) setLoaded(s); });
            }}
            onLoad={() => setLoaded(s)}
            onError={() => setFailed(s)}
          />
        )}
      </Show>
      <Show when={props.presence}>{(p) => <span class="avatar-presence" data-presence={p()} />}</Show>
    </span>
  );
}

/**
 * A wide picture (a profile's or a community's banner) over its colour, the box its size from the
 * start. `data-picture` is `none`, `loading` or `shown`, as `Avatar`'s.
 */
export function Banner(props: { class: string; colour: string; src?: string | null; children?: JSX.Element }) {
  const [loaded, setLoaded] = createSignal<string | null>(null);
  const src = () => props.src ?? null;
  return (
    <div class={props.class} data-picture={src() === null ? "none" : loaded() === src() ? "shown" : "loading"} style={{ "--banner": props.colour }}>
      <Show when={src()} keyed>
        {(s) => <img class="banner-picture" src={s} alt="" decoding="async" draggable={false} ref={(el) => { queueMicrotask(() => { if (el.complete && el.naturalWidth > 0) setLoaded(s); }); }} onLoad={() => setLoaded(s)} />}
      </Show>
      {props.children}
    </div>
  );
}

/**
 * What a read gave: a skeleton while loading, the problem, or `children` made with the value. The
 * children are made again only when the value is another thing (a store keeps a thing asked again
 * the same object), so what they hold, such as a field being typed in, stays.
 */
export function Ready<T>(props: { load: Loaded<T>; children: (v: T) => JSX.Element }) {
  const value = createMemo(() => (props.load.state === "ready" ? props.load.value : undefined));
  const isReady = createMemo(() => props.load.state === "ready");
  const ready = createMemo(() => (isReady() ? { v: value() as T } : null));
  return (
    <Switch>
      <Match when={props.load.state === "loading"}>
        <Skeleton />
      </Match>
      <Match when={props.load.state === "error" ? props.load : null}>
        {(failed) => (
          <p class="problem" role="alert">
            Couldn't load this: {failed().message}
          </p>
        )}
      </Match>
      <Match when={ready()} keyed>
        {(held) => props.children(held.v)}
      </Match>
    </Switch>
  );
}

function dayOf(at: number): string {
  const day = new Date(at).toDateString();
  const now = new Date();
  if (day === now.toDateString()) return "Today at";
  if (day === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString()) return "Yesterday at";
  return new Date(at).toLocaleDateString([], { year: "numeric", month: "numeric", day: "numeric" });
}

/**
 * A moment, readable and machine-readable. `ago`: "5m", "3h", then a short date ("Nov 13", with
 * the year when it isn't this one); `clock`: the time of day; `day`: the time with its day ("Today
 * at 9:14 AM", "Yesterday at …", or the date), as a chat shows a message's time.
 */
export function Time(props: { at: number; as: "ago" | "clock" | "day" }) {
  const clock = () => new Date(props.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const text = () => (props.as === "ago" ? timeAgo(props.at) : props.as === "clock" ? clock() : `${dayOf(props.at)} ${clock()}`);
  return (
    <Show when={props.at !== 0}>
      <time datetime={new Date(props.at).toISOString()} title={new Date(props.at).toLocaleString()}>
        {text()}
      </time>
    </Show>
  );
}

/** The handle a being chose, or a short form of its id where it chose none. */
export function handle(n: { id: string; handle?: string | null }): string {
  return `@${n.handle ?? n.id.slice(0, 6).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
}

export { href } from "./urls.ts";

export function Closed(props: { what: string }) {
  return <p class="closed">This {props.what} isn't shared with you.</p>;
}

/** Where a list's items would be, for a place the viewer may not read: a line, and a note under it where there's one. */
export function ClosedHere(props: { text: string; note: string }) {
  return (
    <div class="closed closed-here">
      <p class="closed-title">{props.text}</p>
      <Show when={props.note !== ""}>
        <p class="closed-note">{props.note}</p>
      </Show>
    </div>
  );
}

export function Empty(props: { children: JSX.Element }) {
  return <p class="empty">{props.children}</p>;
}

/** A being's view as a person whose picture can be drawn: its id and its profile's avatar. */
export function asPerson(t: Thing): { id: string; avatar?: Picture } {
  const avatar = t.profile?.avatar;
  return avatar === undefined ? { id: t.id } : { id: t.id, avatar };
}

export function owner(t: Thing): NonNullable<Thing["owner"]> {
  return t.owner ?? { id: "", name: "someone" };
}

/**
 * What's drawn while something is still loading: a block that stays invisible for a moment (the
 * stylesheet's delay), so a quick answer never flashes it. It has no words, so it never widens the
 * column it's in; its name is for assistive technology.
 */
export function Skeleton() {
  return <div class="loading" role="status" aria-busy="true" aria-label="Loading" />;
}
