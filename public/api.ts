/**
 * The UI's whole connection to the world: the device it looks through, the being it acts as, and
 * the server's generic endpoints. Every app reads projections and sends generic actions; none has
 * an endpoint of its own.
 */
import { createContext } from "preact";
import { useContext, useEffect, useState } from "preact/hooks";
import type { Action, Outcome } from "../src/actions.ts";
import type { Typed } from "../src/kinds.ts";
import type { Here, Projection, Thing } from "../src/views.ts";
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

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(path, { signal }).then(answer);
  const body = (await res.json()) as T | { error: string };
  if (!res.ok) throw new Error((body as { error: string }).error);
  return body as T;
}

const q = (s: Session, extra: Record<string, string | number>): string => {
  const p = new URLSearchParams({ device: s.device, as: s.as, api: String(UI_API.speaks) });
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  return p.toString();
};

/**
 * A navigation's first reads, as the page side declares them to the shell. Every read a page makes
 * goes through `read`, which counts the reads made while the page first draws and hands each the
 * signal that stops it. A stopped read never answers, so what is drawn stays as it is.
 */
export interface FirstReads {
  read: <T>(start: (signal?: AbortSignal) => Promise<T>) => Promise<T>;
}

/** The first reads of the navigation a page is drawn for; none outside a page. */
export const FirstReadsContext = createContext<FirstReads | null>(null);

const readJson = <T>(reads: FirstReads | null, path: string): Promise<T> => (reads === null ? getJson<T>(path) : reads.read((signal) => getJson<T>(path, signal)));

export type Loaded<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: T };

/** Load `path` whenever it or the world changes. */
export function useLoad<T>(path: string | null): Loaded<T> {
  const v = useVersion();
  const reads = useContext(FirstReadsContext);
  const [out, setOut] = useState<Loaded<T>>({ state: "loading" });
  useEffect(() => {
    if (path === null) return;
    let live = true;
    readJson<T>(reads, path).then(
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
  }, [path, v, reads]);
  return out;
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
export function world(s: Session, reads: FirstReads | null = null) {
  const project = (fn: string, args: Record<string, string | number>, depth: number) => readJson<Projection>(reads, paths.project(s, fn, args, depth));
  return {
    me: () => s.as,
    changes: watchWorld,
    thing: (id: string, depth: number) => readJson<Thing>(reads, paths.view(s, id, depth)),
    things: (ids: readonly string[], depth: number) => readJson<Thing[]>(reads, `/api/things?${q(s, { depth, ids: ids.join(",") })}`),
    held: async (kind: string, depth: number) => (await project("held", { kind }, depth)).things,
    items: async (scope: string, depth: number) => (await project("items", { scope }, depth)).things,
    followed: async (follows: string, n: number, depth: number) => (await project("feed", { scope: follows, rel: "follows", n }, depth)).things,
    backlinks: async (scope: string, rel: string, depth: number) => (await project("backlinks", { scope, rel }, depth)).things,
    graph: (scope: string, kind: string, rel: string) => project("graph", { scope, kind, rel }, 0),
    page: async (container: string, after: string | undefined, n: number) => {
      const p = await project("page", after === undefined ? { scope: container, n } : { scope: container, n, after }, 0);
      return { ids: p.ids, next: p.next ?? undefined };
    },
    blob: (scope: string, prop: string) => paths.blob(s, scope, prop),
    act: (action: Action) => act(s, action),
  };
}

export type World = ReturnType<typeof world>;

/** An invite link to a space, made as the session's being: it makes an account if needed and grants membership. */
export async function inviteTo(s: Session, scope: string): Promise<{ ok: true; link: string; lasts: number } | { ok: false; reason: string }> {
  const res = await fetch(`/api/invite?${q(s, {})}`, { method: "POST", body: JSON.stringify({ scope }) }).then(answer);
  const body = (await res.json()) as { ok?: boolean; link?: string; lasts?: number; reason?: string; error?: string };
  if (body.ok === true && typeof body.link === "string") return { ok: true, link: body.link, lasts: body.lasts ?? 0 };
  return { ok: false, reason: body.reason ?? body.error ?? "couldn't make an invite" };
}
