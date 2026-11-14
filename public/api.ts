/**
 * The UI's whole connection to the world: the device it looks through, the being it acts as, and
 * the server's generic endpoints. Every app reads projections and sends generic actions; none has
 * an endpoint of its own.
 */
import { useEffect, useState } from "preact/hooks";
import type { Action, Outcome } from "../src/actions.ts";
import type { Typed } from "../src/kinds.ts";
import type { Here, Projection, Thing } from "../src/views.ts";
import type { SearchQuery } from "../src/search.ts";
import { UI_API, UPDATE_REQUIRED } from "../src/ui-api.ts";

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
  source = new EventSource(`/api/events?device=${encodeURIComponent(device)}&api=${String(UI_API.speaks)}`);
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

let updateRequired = (): void => undefined;

/** What to do when the server no longer speaks this UI's API: take the build it serves now. */
export function onUpdateRequired(fn: () => void): void {
  updateRequired = fn;
}

function answer(res: Response): Response {
  if (res.status === UPDATE_REQUIRED) {
    updateRequired();
    throw new Error("this page is older than its server; updating");
  }
  return res;
}

/**
 * The latest answer to each path asked, and the world's version when it was asked: an answer asked
 * since the last change the device told of is current; an older one is only what was shown before.
 */
const answers = new Map<string, { value: unknown; version: number }>();
/** How many answers are kept; the oldest asked is dropped first. */
const KEPT = 1000;

function keep(path: string, value: unknown, at: number): void {
  answers.delete(path);
  answers.set(path, { value, version: at });
  if (answers.size > KEPT) answers.delete(answers.keys().next().value ?? "");
}

async function getJson<T>(path: string): Promise<T> {
  const at = version;
  const res = await fetch(path).then(answer);
  const body = (await res.json()) as T | { error: string };
  if (!res.ok) throw new Error((body as { error: string }).error);
  keep(path, body, at);
  return body as T;
}

/** The answer for `path`: at once if it's current, else asked. */
function current<T>(path: string): Promise<T> {
  const held = answers.get(path);
  return held?.version === version ? Promise.resolve(held.value as T) : getJson<T>(path);
}

const q = (s: Session, extra: Record<string, string | number>): string => {
  const p = new URLSearchParams({ device: s.device, as: s.as, api: String(UI_API.speaks) });
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  return p.toString();
};

export type Loaded<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: T };

/**
 * Load `path` whenever it or the world changes. An answer already held for `path` is drawn in the
 * same render that asks for it, and stays drawn while it's asked again.
 */
export function useLoad<T>(path: string | null): Loaded<T> {
  const v = useVersion();
  const [out, setOut] = useState<{ path: string | null; loaded: Loaded<T> }>({ path: null, loaded: { state: "loading" } });
  useEffect(() => {
    if (path === null) return;
    let live = true;
    getJson<T>(path).then(
      (value) => {
        if (live) setOut({ path, loaded: { state: "ready", value } });
      },
      (e: unknown) => {
        if (live) setOut({ path, loaded: { state: "error", message: e instanceof Error ? e.message : String(e) } });
      },
    );
    return () => {
      live = false;
    };
  }, [path, v]);
  if (out.path === path && out.loaded.state !== "loading") return out.loaded;
  const held = path === null ? undefined : answers.get(path);
  return held === undefined ? { state: "loading" } : { state: "ready", value: held.value as T };
}

export const paths = {
  devices: () => `/api/devices?api=${String(UI_API.speaks)}`,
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
  const res = await fetch(`/api/act?${q(s, {})}`, { method: "POST", body: JSON.stringify(action) }).then(answer);
  const body = (await res.json()) as Outcome | { error: string };
  const out: Outcome = "error" in body ? { ok: false, reason: body.error } : body;
  if (!out.ok) notify(out.reason);
  bump();
  return out;
}

/** Load everything on screen again, as a reload would. */
export function reload(): void {
  bump();
}

/** Hears every change to what the device holds until the returned function is called. */
export function watchWorld(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * What a session can read and do, as plain functions over the endpoints. Every answer comes later;
 * `changes` says when an answer given may be out of date.
 */
const worlds = new Map<string, ReturnType<typeof makeWorld>>();

/** The same functions for the same session every time, so answers kept per read survive a view drawn again. */
export function world(s: Session): ReturnType<typeof makeWorld> {
  const key = `${s.device}\n${s.as}`;
  let w = worlds.get(key);
  if (w === undefined) {
    w = makeWorld(s);
    worlds.set(key, w);
  }
  return w;
}

function makeWorld(s: Session) {
  const project = (fn: string, args: Record<string, string | number>, depth: number) => current<Projection>(paths.project(s, fn, args, depth));
  return {
    me: () => s.as,
    changes: watchWorld,
    thing: (id: string, depth: number) => current<Thing>(paths.view(s, id, depth)),
    things: (ids: readonly string[], depth: number) => current<Thing[]>(`/api/things?${q(s, { depth, ids: ids.join(",") })}`),
    held: async (kind: string, depth: number) => (await project("held", { kind }, depth)).things,
    items: async (scope: string, depth: number) => (await project("items", { scope }, depth)).things,
    followed: async (follows: string, n: number, depth: number) => (await project("feed", { scope: follows, rel: "follows", n }, depth)).things,
    backlinks: async (scope: string, rel: string, depth: number) => (await project("backlinks", { scope, rel }, depth)).things,
    graph: (scope: string, kind: string, rel: string) => project("graph", { scope, kind, rel }, 0),
    page: async (container: string, after: string | undefined, n: number) => {
      const p = await project("page", after === undefined ? { scope: container, n } : { scope: container, n, after }, 0);
      return { ids: p.ids, next: p.next ?? undefined };
    },
    markers: async (scope: string, prop: string) => {
      const p = await project("markers", { scope, prop }, 0);
      return p.things.map((t) => ({ id: t.id, name: t.typed?.kind === "being" ? t.typed.name : (t.name ?? ""), value: p.values?.[t.id] ?? "" }));
    },
    /** Full-text search as this session reads; the server's index is a stand-in until the core has one (src/search.ts). */
    search: async (q: SearchQuery) => {
      const args: Record<string, string | number> = { q: q.text, sort: q.sort, n: q.n, filters: JSON.stringify(q.filters) };
      if (q.cursor !== undefined) args.cursor = q.cursor;
      const p = await project("search", args, 1);
      const hits = (p.hits ?? []).flatMap((h, i) => {
        const thing = p.things[i];
        return thing === undefined ? [] : [{ ...h, thing }];
      });
      return { hits, next: p.next ?? null };
    },
    blob: (scope: string, prop: string) => paths.blob(s, scope, prop),
    act: (action: Action) => act(s, action),
  };
}

export type World = ReturnType<typeof world>;
