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

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const at = version;
  const res = await fetch(path, { signal }).then(answer);
  const body = (await res.json()) as T | { error: string };
  if (!res.ok) throw new Error((body as { error: string }).error);
  keep(path, body, at);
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

/** The answer for `path`: at once if it's current, else asked (as one of the navigation's first reads, if any). */
function current<T>(reads: FirstReads | null, path: string): Promise<T> {
  const held = answers.get(path);
  return held?.version === version ? Promise.resolve(held.value as T) : readJson<T>(reads, path);
}

export type Loaded<T> = { state: "loading" } | { state: "error"; message: string } | { state: "ready"; value: T };

/**
 * Load `path` whenever it or the world changes. An answer already held for `path` is drawn in the
 * same render that asks for it, and stays drawn while it's asked again.
 */
export function useLoad<T>(path: string | null): Loaded<T> {
  const v = useVersion();
  const reads = useContext(FirstReadsContext);
  const [out, setOut] = useState<{ path: string | null; loaded: Loaded<T> }>({ path: null, loaded: { state: "loading" } });
  useEffect(() => {
    if (path === null) return;
    let live = true;
    readJson<T>(reads, path).then(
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
  }, [path, v, reads]);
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

/** Show a notice that no one's action caused, such as an update being ready. */
export function announce(message: string): void {
  notify(message);
}

export const NOT_ANSWERING = "This node isn't answering. Check your connection, then try again.";

/**
 * A refusal as the person who acted reads it: the core's and the node's reasons in plain words, and
 * any other reason as a sentence.
 */
export function readable(reason: string): string {
  const needs = /^needs (\S+)$/.exec(reason)?.[1];
  if (needs !== undefined) return `You aren't allowed to do that here: it takes ${needs === "admin" ? "an admin" : `${needs} access`}, which you don't have.`;
  if (reason === "banned") return "You're banned from this.";
  if (/doesn't hold scope|doesn't hold the container/.test(reason)) return "This device doesn't have that yet, so it can't change it. Try again once it has loaded.";
  if (reason.includes("holds no key for")) return "This device can't act as that persona.";
  if (reason === "waiting for something it depends on") return "That's waiting for something it depends on to arrive. Try again in a moment.";
  if (reason === "sign in as that being first") return "Sign in on this node as that persona first.";
  const s = reason.trim();
  if (s === "") return "That didn't work, and the node didn't say why.";
  const sentence = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;
}

export interface Failed {
  ok: false;
  reason: string;
}

/** A JSON request whose every failure, the node not answering included, is an answer with a readable reason. */
async function ask(path: string, init: RequestInit): Promise<{ ok: true; body: Record<string, unknown> } | Failed> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    return { ok: false, reason: NOT_ANSWERING };
  }
  if (res.status === UPDATE_REQUIRED) {
    updateRequired();
    return { ok: false, reason: "This page is older than its node and is updating now. Try again once it has." };
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return { ok: false, reason: `The node answered ${`${String(res.status)} ${res.statusText}`.trim()} instead of what was asked.` };
  }
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  if (res.ok && b.ok !== false) return { ok: true, body: b };
  const reason = typeof b.reason === "string" ? b.reason : typeof b.error === "string" ? b.error : `That didn't work (${String(res.status)})`;
  return { ok: false, reason: readable(reason) };
}

/** Send a generic action as the session's being. Every failure is answered with a readable reason, never thrown. */
export async function act(s: Session, action: Action): Promise<Outcome> {
  const out = await ask(`/api/act?${q(s, {})}`, { method: "POST", body: JSON.stringify(action) });
  bump();
  if (!out.ok) return out;
  return typeof out.body.made === "string" ? { ok: true, made: out.body.made } : { ok: true };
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
const worlds = new Map<string, { world: ReturnType<typeof makeWorld>; reads: { now: FirstReads | null } }>();

/**
 * The same functions for the same session every time, so answers kept per read survive a view
 * drawn again; the navigation's first reads they count against are whichever were handed last.
 */
export function world(s: Session, reads: FirstReads | null = null): ReturnType<typeof makeWorld> {
  const key = `${s.device}
${s.as}`;
  let w = worlds.get(key);
  if (w === undefined) {
    const slot = { now: reads };
    w = { world: makeWorld(s, slot), reads: slot };
    worlds.set(key, w);
  }
  w.reads.now = reads;
  return w.world;
}

function makeWorld(s: Session, reads: { now: FirstReads | null }) {
  const project = (fn: string, args: Record<string, string | number>, depth: number) => current<Projection>(reads.now, paths.project(s, fn, args, depth));
  return {
    me: () => s.as,
    changes: watchWorld,
    thing: (id: string, depth: number) => current<Thing>(reads.now, paths.view(s, id, depth)),
    things: (ids: readonly string[], depth: number) => current<Thing[]>(reads.now, `/api/things?${q(s, { depth, ids: ids.join(",") })}`),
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
    invite: (scope: string) => inviteTo(s, scope),
    removeMember: (scope: string, member: string) => removeFrom(s, scope, member),
    blob: (scope: string, prop: string) => paths.blob(s, scope, prop),
    act: (action: Action) => act(s, action),
  };
}

export type World = ReturnType<typeof world>;

/** Takes a member's membership of a space away (a kick), as the session's being; the core decides whether it may. */
export async function removeFrom(s: Session, scope: string, member: string): Promise<{ ok: true; kept: string[] } | Failed> {
  const out = await ask(`/api/remove-member?${q(s, {})}`, { method: "POST", body: JSON.stringify({ scope, member }) });
  bump();
  if (!out.ok) return out;
  const kept = out.body.kept;
  return { ok: true, kept: Array.isArray(kept) ? kept.filter((k): k is string => typeof k === "string") : [] };
}

/** An invite link to a space, made as the session's being: it makes an account if needed and grants membership. */
export async function inviteTo(s: Session, scope: string): Promise<{ ok: true; link: string; lasts: number } | Failed> {
  const out = await ask(`/api/invite?${q(s, {})}`, { method: "POST", body: JSON.stringify({ scope }) });
  if (!out.ok) return out;
  const { link, lasts } = out.body;
  return typeof link === "string" ? { ok: true, link, lasts: typeof lasts === "number" ? lasts : 0 } : { ok: false, reason: "The node answered without an invite link." };
}
