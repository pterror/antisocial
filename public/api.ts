/**
 * The UI's whole connection to the world: the device it looks through, the being it acts as, and
 * the server's generic endpoints. Every app reads projections and sends generic actions; none has
 * an endpoint of its own.
 */
import { useEffect, useState } from "preact/hooks";
import type { Action, Outcome } from "../src/actions.ts";
import type { Typed } from "../src/kinds.ts";
import type { Here, Projection, Thing } from "../src/views.ts";

export type { Thing, Typed };

export interface Session {
  device: string;
  as: string;
}

export interface Devices {
  devices: Here[];
  directory: { id: string; name: string; knownTo: string[] }[];
}

let version = 0;
const listeners = new Set<() => void>();
let source: EventSource | null = null;

/** Re-render whatever reads the world when the device's replica changes. */
export function watch(device: string): void {
  source?.close();
  source = new EventSource(`/api/events?device=${encodeURIComponent(device)}`);
  let queued = false;
  source.onmessage = () => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      bump();
    }, 60);
  };
}

function bump(): void {
  version++;
  for (const fn of listeners) fn();
}

export function useVersion(): number {
  const [v, setV] = useState(version);
  useEffect(() => {
    const fn = () => {
      setV(version);
    };
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return v;
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path);
  const body = (await res.json()) as T | { error: string };
  if (!res.ok) throw new Error((body as { error: string }).error);
  return body as T;
}

const q = (s: Session, extra: Record<string, string | number>): string => {
  const p = new URLSearchParams({ device: s.device, as: s.as });
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  return p.toString();
};

export type Loaded<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: T };

/** Load `path` whenever it or the world changes. */
export function useLoad<T>(path: string | null): Loaded<T> {
  const v = useVersion();
  const [out, setOut] = useState<Loaded<T>>({ state: "loading" });
  useEffect(() => {
    if (path === null) return;
    let live = true;
    getJson<T>(path).then(
      (value) => {
        if (live) setOut({ state: "ready", value });
      },
      (e: unknown) => {
        if (live) setOut({ state: "error", message: e instanceof Error ? e.message : String(e) });
      },
    );
    return () => {
      live = false;
    };
  }, [path, v]);
  return out;
}

export const paths = {
  devices: () => "/api/devices",
  view: (s: Session, scope: string, depth = 1) => `/api/view?${q(s, { scope, depth })}`,
  project: (s: Session, fn: string, args: Record<string, string | number>, depth = 1) => `/api/project?${q(s, { fn, depth, ...args })}`,
  blob: (s: Session, scope: string, prop: string) => `/api/blob?${q(s, { scope, prop })}`,
};

export function useThing(s: Session, scope: string | null, depth = 1): Loaded<Thing> {
  return useLoad<Thing>(scope === null ? null : paths.view(s, scope, depth));
}

export function useProjection(s: Session, fn: string, args: Record<string, string | number> | null, depth = 1): Loaded<Projection> {
  return useLoad<Projection>(args === null ? null : paths.project(s, fn, args, depth));
}

export type Notify = (message: string) => void;
let notify: Notify = () => undefined;
export function onNotice(fn: Notify): void {
  notify = fn;
}

/** Show a notice, as a refusal is shown. */
export function announce(message: string): void {
  notify(message);
}

/** Send a generic action as the session's being. Refusals are shown, not thrown. */
export async function act(s: Session, action: Action): Promise<Outcome> {
  const res = await fetch(`/api/act?${q(s, {})}`, { method: "POST", body: JSON.stringify(action) });
  const body = (await res.json()) as Outcome | { error: string };
  const out: Outcome = "error" in body ? { ok: false, reason: body.error } : body;
  if (!out.ok) notify(out.reason);
  bump();
  return out;
}

// --- Reading typed things --------------------------------------------------------------------------

export function textOf(t: Thing): string {
  return t.typed?.kind === "message" ? t.typed.text : t.typed?.kind === "block" ? t.typed.text : "";
}

export function titleOf(t: Thing): string {
  if (t.typed?.kind === "page") return t.typed.title;
  if (t.typed?.kind === "place" && t.typed.name !== "") return t.typed.name;
  return t.name ?? "";
}

/** How many authors marked `prop` with each value, and the sum of numeric values. */
export function marked(t: Thing, prop: string): { count: number; sum: number; byValue: Record<string, number> } {
  const byValue = t.marks?.[prop] ?? {};
  let count = 0;
  let sum = 0;
  for (const [v, n] of Object.entries(byValue)) {
    count += n;
    const num = Number(v);
    if (Number.isFinite(num)) sum += num * n;
  }
  return { count, sum, byValue };
}

export function mine(t: Thing, prop: string): string | number | null {
  const v = t.mine?.[prop];
  return typeof v === "string" || typeof v === "number" ? v : null;
}

export function messages(t: Thing): Thing[] {
  return (t.contains ?? []).filter((c) => c.held && c.typed?.kind === "message");
}

export function timeAgo(at: number | undefined): string {
  if (at === undefined || at === 0) return "";
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return `${String(s)}s`;
  if (s < 3600) return `${String(Math.floor(s / 60))}m`;
  if (s < 86400) return `${String(Math.floor(s / 3600))}h`;
  return new Date(at).toLocaleDateString();
}

export function clock(at: number | undefined): string {
  return at === undefined ? "" : new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Being ids among a thing's role holders: principals that aren't `*`, keys or `role@scope`. */
export function beingsIn(t: Thing): { id: string; name: string; roles: string[] }[] {
  return (t.roles ?? []).filter((r) => r.principal.id !== "*" && !r.principal.id.includes("@") && !r.principal.id.startsWith("key:")).map((r) => ({ ...r.principal, roles: r.roles }));
}

/** The text change that turns `from` into `to`, as one splice, so concurrent edits elsewhere survive. */
export function splice(from: string, to: string): { index: number; deleteCount: number; insert: string } | null {
  if (from === to) return null;
  let start = 0;
  while (start < from.length && start < to.length && from[start] === to[start]) start++;
  let end = 0;
  while (end < from.length - start && end < to.length - start && from[from.length - 1 - end] === to[to.length - 1 - end]) end++;
  return { index: start, deleteCount: from.length - start - end, insert: to.slice(start, to.length - end) };
}

/** When a thing was written: the time its author claims, where it carries one, else when its op was made. */
export function when(t: Thing): number {
  return (t.typed?.kind === "message" ? t.typed.published : null) ?? t.at ?? 0;
}

/** Load everything on screen again, as a reload would. */
export function reload(): void {
  bump();
}
