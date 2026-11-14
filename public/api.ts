/**
 * The UI's whole connection to the world: the device it looks through, the being it acts as, and
 * the server's generic endpoints. Every app reads projections and sends generic actions; none has
 * an endpoint of its own.
 */
import { createComputed, createContext, createSignal, onCleanup, untrack, useContext, type Accessor } from "solid-js";
import type { Action, Json, Outcome } from "../src/actions.ts";
import { createLoaded, type Loaded } from "./space/read.ts";
import { mediaType } from "./space/attach.tsx";
import type { Picture, Typed } from "../src/kinds.ts";
import type { Here, Projection, Thing, Version } from "../src/views.ts";
import type { Previewed } from "../src/preview.ts";
import type { SearchQuery } from "../src/search.ts";
import { UI_API, UPDATE_REQUIRED } from "../src/ui-api.ts";

export type { Picture, Thing, Typed, Version };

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
  let signalQueued = false;
  source.addEventListener("signal", () => {
    if (signalQueued) return;
    signalQueued = true;
    setTimeout(() => {
      signalQueued = false;
      for (const fn of signalListeners) fn();
    }, 60);
  });
}

const signalListeners = new Set<() => void>();

/** How often reads of signals ask again with no signal arriving, since a signal's end comes with no event (ms). */
const SIGNAL_TICK = 5000;

/**
 * Hears signals arriving on the device, and a tick while anything listens, until the returned
 * function is called. Signals change nothing the replica's reads answer, so these are apart from `watchWorld`.
 */
export function watchSignals(listener: () => void): () => void {
  signalListeners.add(listener);
  const tick = setInterval(listener, SIGNAL_TICK);
  return () => {
    signalListeners.delete(listener);
    clearInterval(tick);
  };
}

/** A signal as a reader is handed it: who made it, when (ms) and what it says. */
export interface SignalSeen {
  by: string;
  at: number;
  payload: Record<string, Json>;
}

function bump(): void {
  version++;
  for (const fn of listeners) fn();
}

/** The world's version, as a signal for as long as the computation that makes it lives. */
export function createVersion(): Accessor<number> {
  const [v, setV] = createSignal(version);
  const fn = () => {
    setV(version);
  };
  listeners.add(fn);
  onCleanup(() => {
    listeners.delete(fn);
  });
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

export type { Loaded };

/**
 * Loads `path()` whenever it or the world changes. An answer already held for a path is there in
 * the same pass that asks for it, and stays while it's asked again.
 */
export function createLoad<T>(path: Accessor<string | null>): Accessor<Loaded<T>> {
  const v = createVersion();
  const reads = useContext(FirstReadsContext);
  const out = createLoaded<T>();
  let asked = 0;
  let last: string | null = null;
  createComputed(() => {
    v();
    const p = path();
    untrack(() => {
      const n = ++asked;
      if (p === null) {
        last = null;
        out.set({ state: "loading" });
        return;
      }
      if (p !== last || out.loaded().state !== "ready") {
        const held = answers.get(p);
        out.set(held === undefined ? { state: "loading" } : { state: "ready", value: held.value as T });
      }
      last = p;
      readJson<T>(reads, p).then(
        (value) => {
          if (n === asked) out.set({ state: "ready", value });
        },
        (e: unknown) => {
          if (n === asked) out.set({ state: "error", message: e instanceof Error ? e.message : String(e) });
        },
      );
    });
  });
  return out.loaded;
}

export const paths = {
  devices: () => `/api/devices?api=${String(UI_API.speaks)}`,
  view: (s: Session, scope: string, depth = 1) => `/api/view?${q(s, { scope, depth })}`,
  project: (s: Session, fn: string, args: Record<string, string | number>, depth = 1) => `/api/project?${q(s, { fn, depth, ...args })}`,
  blob: (s: Session, scope: string, prop: string, file?: { name: string; download: boolean }) =>
    `/api/blob?${q(s, file === undefined ? { scope, prop } : { scope, prop, name: file.name, download: file.download ? 1 : 0 })}`,
  /** A picture's own bytes, by hash: the address changes when the picture does, so it can be kept. */
  picture: (s: Session, p: Picture) => `/api/blob?${q(s, { scope: p.scope, prop: p.prop, blob: p.blob })}`,
};

export function createThing(s: Accessor<Session>, scope: Accessor<string | null>, depth = 1): Accessor<Loaded<Thing>> {
  return createLoad<Thing>(() => {
    const id = scope();
    return id === null ? null : paths.view(s(), id, depth);
  });
}

export function createProjection(s: Accessor<Session>, fn: string, args: Accessor<Record<string, string | number> | null>, depth = 1): Accessor<Loaded<Projection>> {
  return createLoad<Projection>(() => {
    const a = args();
    return a === null ? null : paths.project(s(), fn, a, depth);
  });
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
    /** The newest `n` items across what `scope` relates to by `rel` and `also`, a being read as its `places` (src/views.ts `feed`). */
    across: async (scope: string, rel: string, places: readonly string[], also: readonly string[], n: number, depth: number) => (await project("feed", { scope, rel, places: places.join(","), also: also.join(","), n }, depth)).things,
    backlinks: async (scope: string, rel: string, depth: number) => (await project("backlinks", { scope, rel }, depth)).things,
    graph: (scope: string, kind: string, rel: string) => project("graph", { scope, kind, rel }, 0),
    /** With `kinds`, only items of those kinds; a page may then hold fewer than `n`. */
    page: async (container: string, after: string | undefined, n: number, kinds?: readonly string[]) => {
      const p = await project("page", { scope: container, n, ...(after === undefined ? {} : { after }), ...(kinds === undefined ? {} : { kinds: kinds.join(",") }) }, 0);
      return { ids: p.ids, next: p.next ?? undefined };
    },
    /** Each author's latest mark of `prop` in `scope`, of those claiming a time before `before` (ms) where given. */
    markers: async (scope: string, prop: string, before?: number) => {
      const p = await project("markers", before === undefined ? { scope, prop } : { scope, prop, before }, 0);
      return p.things.map((t) => ({ id: t.id, name: t.name ?? "", value: p.values?.[t.id] ?? "", ...(t.profile?.avatar === undefined ? {} : { avatar: t.profile.avatar }) }));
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
    /** What many people are writing about in the last `days`, from the search stand-in (src/search.ts). */
    /** What concerns this session's being, newest first, with the things that caused it; `defaults` (a JSON list of causes) is heard where its settings say nothing; `within` (a JSON list of kinds) keeps those that happened in such places. A stand-in until the core indexes it (src/notifications.ts). */
    notices: async (defaults: string, within: string, n: number) => {
      const p = await project("notifications", { defaults, in: within, n }, 1);
      return { notices: p.notices ?? [], things: p.things };
    },
    /** How each being presenting a profile for `space` is shown there, by being. */
    profiles: async (space: string) => (await project("profiles", { scope: space }, 0)).profiles ?? {},
    trends: async (days: number, n: number) => (await project("trends", { days, n }, 0)).trends ?? [],
    /** Every version of a prop, oldest first, from the core's op history. */
    edits: async (scope: string, prop: string) => (await project("edits", { scope, prop }, 0)).versions ?? [],
    invite: (scope: string) => inviteTo(s, scope),
    /** A space's history, newest first, as this session may read it (src/views.ts `audit`). */
    audit: async (scope: string, n: number) => (await project("audit", { scope, n }, 0)).audit ?? [],
    /** The node's invites to a space, for its admins, and when its invites are paused until, if they are. */
    invites: (scope: string) => invitesTo(s, scope),
    revokeInvite: (scope: string, id: string) => revokeInviteTo(s, scope, id),
    blob: (scope: string, prop: string) => paths.blob(s, scope, prop),
    /** Where a picture a view names is served. */
    picture: (p: Picture) => paths.picture(s, p),
    /** Where an attached file is served under its own name, to open or to save. */
    file: (scope: string, prop: string, name: string, download: boolean) => paths.blob(s, scope, prop, { name, download }),
    /** Bytes attached to a thing as `prop`, reporting how much has been sent; every failure is an answer with a reason. */
    upload: (scope: string, prop: string, file: Blob, progress: (sent: number, total: number) => void) => upload(s, scope, prop, file, progress),
    /** A link's preview, made by the node; its image is fetched through `previewImage`. */
    preview: (url: string) => getJson<Previewed>(`/api/preview?${q(s, { url })}`).catch((): Previewed => ({ ok: false, reason: NOT_ANSWERING })),
    previewImage: (url: string) => `/api/preview/image?${q(s, { url })}`,
    act: (action: Action) => act(s, action),
    /** What the session's being hasn't read in each of `scopes` and in every held place of `kinds` with something unread (both JSON lists), by place, with those places (src/unreads.ts). */
    unreads: async (scopes: string, kinds: string) => {
      const p = await project("unreads", { scopes, kinds }, 0);
      return { unreads: p.unreads ?? {}, things: p.things };
    },
    signalChanges: watchSignals,
    /** The live signals of each of `scopes` (a comma-separated list) the session may read, oldest first, by scope. Never kept: each ask is answered afresh. */
    signals: async (scopes: string) => (await getJson<{ signals: Record<string, SignalSeen[]> }>(`/api/signals?${q(s, { scopes })}`)).signals,
    /** Signs and sends a signal of `scope` as the session's being. */
    signal: async (scope: string, payload: Record<string, Json>): Promise<Outcome> => {
      const out = await ask(`/api/signal?${q(s, {})}`, { method: "POST", body: JSON.stringify({ scope, payload }) });
      return out.ok ? { ok: true } : out;
    },
  };
}

export type World = ReturnType<typeof world>;

/**
 * Uploads bytes as an attachment over XMLHttpRequest, the one request a page can watch the upload
 * progress of. Answers as `act` does: every failure with a readable reason, never thrown.
 */
function upload(s: Session, scope: string, prop: string, file: Blob, progress: (sent: number, total: number) => void): Promise<Outcome> {
  return new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open("POST", `/api/attach?${q(s, { scope, prop, type: mediaType(file) })}`);
    x.upload.onprogress = (e) => {
      progress(e.loaded, e.lengthComputable ? e.total : file.size);
    };
    x.onerror = () => {
      resolve({ ok: false, reason: NOT_ANSWERING });
    };
    x.onabort = () => {
      resolve({ ok: false, reason: "The upload was stopped." });
    };
    x.onload = () => {
      bump();
      if (x.status === UPDATE_REQUIRED) {
        updateRequired();
        resolve({ ok: false, reason: "This page is older than its node and is updating now. Try again once it has." });
        return;
      }
      let b: Record<string, unknown> = {};
      try {
        const v: unknown = JSON.parse(x.responseText);
        if (typeof v === "object" && v !== null) b = v as Record<string, unknown>;
      } catch {
        resolve({ ok: false, reason: `The node answered ${String(x.status)} instead of what was asked.` });
        return;
      }
      if (x.status < 300 && b.ok !== false) resolve({ ok: true });
      else resolve({ ok: false, reason: readable(typeof b.reason === "string" ? b.reason : typeof b.error === "string" ? b.error : `That didn't work (${String(x.status)})`) });
    };
    x.send(file);
  });
}

/** One of the node's invites to a space, as its admins see it. */
export interface SpaceInvite {
  id: string;
  by: { id: string; name: string } | null;
  made: number;
  expires: number;
  uses: number;
  maxUses: number;
  state: string;
}

const NOT_JSON = "The node answered without the invites.";

/** The node's invites to a space, for its admins: each invite, and when its invites are paused until (null if they aren't). */
export async function invitesTo(s: Session, scope: string): Promise<{ ok: true; invites: SpaceInvite[]; paused: number | null } | Failed> {
  let res: Response;
  try {
    res = await fetch(`/api/invites?${q(s, { scope })}`).then(answer);
  } catch {
    return { ok: false, reason: NOT_ANSWERING };
  }
  const b = (await res.json().catch(() => null)) as { ok?: boolean; invites?: SpaceInvite[]; paused?: number | null; error?: string } | null;
  if (b === null) return { ok: false, reason: NOT_JSON };
  if (!res.ok || b.invites === undefined) return { ok: false, reason: readable(b.error ?? NOT_JSON) };
  return { ok: true, invites: b.invites, paused: b.paused ?? null };
}

/** Revokes one of a space's invites, as its admin. */
export async function revokeInviteTo(s: Session, scope: string, id: string): Promise<{ ok: true } | Failed> {
  const out = await ask(`/api/invites/revoke?${q(s, {})}`, { method: "POST", body: JSON.stringify({ scope, id }) });
  bump();
  return out.ok ? { ok: true } : out;
}

/** An invite link to a space, made as the session's being: it makes an account if needed and grants membership. */
export async function inviteTo(s: Session, scope: string): Promise<{ ok: true; link: string; lasts: number } | Failed> {
  const out = await ask(`/api/invite?${q(s, {})}`, { method: "POST", body: JSON.stringify({ scope }) });
  if (!out.ok) return out;
  const { link, lasts } = out.body;
  return typeof link === "string" ? { ok: true, link, lasts: typeof lasts === "number" ? lasts : 0 } : { ok: false, reason: "The node answered without an invite link." };
}
