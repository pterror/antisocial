import type { ComponentChildren } from "preact";
import type { Loaded } from "./space/read.ts";
import { timeAgo, type Thing } from "./things.ts";

/** A hue picked from an id, so a being or a space keeps its colour everywhere it's drawn. */
export function hueOf(id: string): number {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 997;
  return [12, 38, 160, 200, 260, 300, 340][h % 7] ?? 200;
}

/** A being's initial on its colour. Size and colour reach the stylesheet as `--avatar-size` and `--avatar-hue`. */
export function Avatar(props: { id: string; name: string; size?: number }) {
  return (
    <span class="avatar" data-morph={`avatar:${props.id}`} style={{ "--avatar-hue": String(hueOf(props.id)), "--avatar-size": `${String(props.size ?? 40)}px` }} aria-hidden="true">
      {(props.name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

export function Show<T>(props: { load: Loaded<T>; children: (v: T) => ComponentChildren }) {
  if (props.load.state === "loading") return <Skeleton />;
  if (props.load.state === "error") return <p class="problem" role="alert">Couldn't load this: {props.load.message}</p>;
  return <>{props.children(props.load.value)}</>;
}

function dayOf(at: number): string {
  const day = new Date(at).toDateString();
  const now = new Date();
  if (day === now.toDateString()) return "Today at";
  if (day === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString()) return "Yesterday at";
  return new Date(at).toLocaleDateString([], { year: "numeric", month: "numeric", day: "numeric" });
}

/** A moment, readable and machine-readable. */
/** `ago`: "5m", "3h", a date; `clock`: the time of day; `day`: the time with its day ("Today at 9:14 AM", "Yesterday at …", or the date), as a chat shows a message's time. */
export function Time(props: { at: number; as: "ago" | "clock" | "day" }) {
  if (props.at === 0) return null;
  const clock = new Date(props.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const text = props.as === "ago" ? timeAgo(props.at) : props.as === "clock" ? clock : `${dayOf(props.at)} ${clock}`;
  return (
    <time datetime={new Date(props.at).toISOString()} title={new Date(props.at).toLocaleString()}>
      {text}
    </time>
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

export function Empty(props: { children: ComponentChildren }) {
  return <p class="empty">{props.children}</p>;
}

export function owner(t: Thing): { id: string; name: string; handle?: string } {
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
