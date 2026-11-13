import type { ComponentChildren } from "preact";
import { useThing, type Loaded, type Session, type Thing } from "./api.ts";

const hues = [12, 38, 160, 200, 260, 300, 340];

/** A round avatar: the being's initial on a colour picked from its id. */
export function Avatar(props: { id: string; name: string; size?: number; ring?: boolean }) {
  const size = props.size ?? 40;
  let h = 0;
  for (const ch of props.id) h = (h * 31 + ch.charCodeAt(0)) % 997;
  const hue = hues[h % hues.length] ?? 200;
  return (
    <span
      class={props.ring === true ? "avatar ring" : "avatar"}
      style={{ width: `${String(size)}px`, height: `${String(size)}px`, fontSize: `${String(Math.round(size * 0.45))}px`, background: `hsl(${String(hue)} 55% 48%)` }}
      aria-hidden="true"
    >
      {(props.name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}

export function Show<T>(props: { load: Loaded<T>; children: (v: T) => ComponentChildren }) {
  if (props.load.state === "loading") return <div class="muted pad">Loading…</div>;
  if (props.load.state === "error") return <div class="muted pad">Couldn't load this: {props.load.message}</div>;
  return <>{props.children(props.load.value)}</>;
}

/** A being's display name, loaded by id. */
export function useName(s: Session, id: string | undefined): string {
  const t = useThing(s, id ?? null, 0);
  if (t.state !== "ready") return "";
  return t.value.typed?.kind === "being" ? t.value.typed.name : (t.value.name ?? "");
}

/** The handle a being chose, or a short form of its id where it chose none. */
export function handle(n: { id: string; handle?: string | null }): string {
  return `@${n.handle ?? n.id.slice(0, 6).toLowerCase().replace(/[^a-z0-9]/g, "x")}`;
}

export function href(...parts: string[]): string {
  return `#/${parts.map(encodeURIComponent).join("/")}`;
}

export function Closed(props: { what: string }) {
  return <div class="closed">This {props.what} isn't shared with you.</div>;
}

export function owner(t: Thing): { id: string; name: string; handle?: string } {
  return t.owner ?? { id: "", name: "someone" };
}
