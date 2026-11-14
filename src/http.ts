/**
 * The HTTP API over a set of devices: generic projections, views, blobs and actions. It holds no
 * state of its own; every answer is read from a device's replica when asked.
 */
import { ActionError, attachBytes, parseAction, perform } from "./actions.ts";
import { beingOf, DeviceError, type Device, type JsonObject } from "./device.ts";
import { LinkError } from "./link.ts";
import { UI_API, UPDATE_REQUIRED } from "./ui-api.ts";
import type { Identity } from "./core.ts";
import { audit, backlinks, chain, edits, feed, graph, here, items, markers, mutual, nameOf, page, profilesIn, score, tally, view, type Projection } from "./views.ts";
import type { Previews } from "./preview.ts";
import { search, trends, type SearchFilters, type SearchSort } from "./search.ts";
import { notices } from "./notifications.ts";
import { unreadOfKinds, unreads } from "./unreads.ts";
import type { Directory } from "./world.ts";
import type { Hosted } from "./accounts/hosted.ts";
import { LIFETIME } from "./accounts/lifetimes.ts";
import { MEMBERSHIP } from "./membership.ts";

export interface Served {
  devices: Map<string, Device>;
  directory: Directory;
  /** The node's own device, holding accounts' beings: used only by a request whose session may act as the being it names. */
  hosted?: { device: Device; mayActAs: (req: Request, being: string) => Promise<boolean>; inviteLink: Hosted["inviteLink"]; invitesTo: Hosted["invitesTo"]; revokeInviteTo: Hosted["revokeInviteTo"]; paused: Hosted["paused"] };
  /** Link previews made at the node's edge; none where the node doesn't make them. */
  previews?: Previews;
}

/** The largest upload one attach takes, in bytes. */
export const MAX_UPLOAD = 100 * 1024 * 1024;

/** A media type as an upload names it: `type/subtype`, nothing else. */
const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i;

/**
 * The one byte range a `Range` header asks of `size` bytes (RFC 9110 §14.1.2), inclusive; null for
 * the whole (no header, several ranges, or a form not understood, which the RFC lets a server ignore).
 */
export function byteRange(header: string | null, size: number): { from: number; to: number } | "unsatisfiable" | null {
  const m = header === null ? null : /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (m === null) return null;
  const [, a = "", b = ""] = m;
  if (a === "" && b === "") return null;
  if (a === "") {
    const last = Number(b);
    return last === 0 || size === 0 ? "unsatisfiable" : { from: Math.max(0, size - last), to: size - 1 };
  }
  const from = Number(a);
  if (from >= size) return "unsatisfiable";
  const to = b === "" ? size - 1 : Math.min(Number(b), size - 1);
  return to < from ? null : { from, to };
}

export { MEMBERSHIP };

/**
 * Whether `being` holds `admin` on `scope`, the role the core requires to grant (so to invite).
 * Only a direct grant counts: admin held through another role (`mod@server`) isn't seen, since the
 * core offers no way to ask whether a being may do a verb (CORE-FINDINGS 13). The core judges the
 * grants again when the invite is used.
 */
function holdsAdmin(device: Device, being: string, scope: string): boolean {
  return device.world.state(scope)?.roles[being]?.includes("admin") === true;
}

class BadRequest extends Error {}

const json = (body: unknown, status = 200): Response => Response.json(body, { status });

/** The endpoints a person acts through. Every failure they answer is `{ ok: false, reason }`, as a refusal is; the read endpoints answer `{ error }`. */
const ACTIONS = new Set(["/api/act", "/api/attach", "/api/invite", "/api/invites/revoke", "/api/meet", "/api/signal"]);

/** The largest signal payload taken, in bytes of JSON: a signal says something small and momentary. */
const MAX_SIGNAL = 1024;

const failure = (url: URL, message: string, status: number): Response => json(ACTIONS.has(url.pathname) ? { ok: false, reason: message } : { error: message }, status);

function param(url: URL, k: string): string {
  const v = url.searchParams.get(k);
  if (v === null || v === "") throw new BadRequest(`missing ${k}`);
  return v;
}

/** A comma-separated parameter as its parts; none when it's absent or empty. */
function listOf(url: URL, k: string): string[] {
  return (url.searchParams.get(k) ?? "").split(",").filter((x) => x !== "");
}

function whole(url: URL, k: string, fallback: number, max: number): number {
  const raw = url.searchParams.get(k);
  const n = raw === null ? fallback : Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new BadRequest(`${k} must be a whole number up to ${String(max)}`);
  return n;
}

/** Most items one page, feed or batch of things answers. */
const MAX_PAGE = 200;

const SORTS: readonly SearchSort[] = ["relevance", "newest", "oldest", "top"];
const HAS = ["link", "image", "embed"] as const;

/** Search filters from `filters`, a JSON object of the `SearchFilters` shape. */
function filtersFrom(url: URL): SearchFilters {
  const raw = url.searchParams.get("filters");
  if (raw === null || raw === "") return {};
  const v: unknown = JSON.parse(raw);
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new BadRequest("filters must be an object");
  const o = v as Record<string, unknown>;
  const strs = (k: string): string[] | undefined => {
    const x = o[k];
    if (x === undefined) return undefined;
    if (!Array.isArray(x) || !x.every((s): s is string => typeof s === "string")) throw new BadRequest(`filters.${k} must be a list of strings`);
    return x;
  };
  const time = (k: string): number | undefined => {
    const x = o[k];
    if (x === undefined) return undefined;
    if (typeof x !== "number") throw new BadRequest(`filters.${k} must be a time in ms`);
    return x;
  };
  const has = strs("has");
  if (has?.some((h) => !(HAS as readonly string[]).includes(h)) === true) throw new BadRequest(`filters.has must be some of ${HAS.join(", ")}`);
  const out: SearchFilters = {};
  const from = strs("from");
  const inside = strs("in");
  const mentions = strs("mentions");
  const kinds = strs("kinds");
  const places = strs("places");
  const before = time("before");
  const after = time("after");
  if (from) out.from = from;
  if (inside) out.in = inside;
  if (has) out.has = has.filter((h): h is (typeof HAS)[number] => (HAS as readonly string[]).includes(h));
  if (mentions) out.mentions = mentions;
  if (kinds) out.kinds = kinds;
  if (places) out.places = places;
  if (before !== undefined) out.before = before;
  if (after !== undefined) out.after = after;
  return out;
}

/**
 * What the being hears about, by scope, from its prefs: its `notify` setting, with every scope its
 * `notify.mute` setting mutes at `now` hearing nothing (a mute ends at its time, or null for never).
 */
function notifySettings(device: Device, being: string, now: number): Record<string, string[]> {
  const prefs = device.world.state(being)?.props.prefs;
  const settings = typeof prefs === "string" ? device.world.state(prefs)?.props.settings : undefined;
  const of = (k: string) => {
    const v = typeof settings === "object" && settings !== null && !Array.isArray(settings) ? settings[k] : undefined;
    return typeof v === "object" && v !== null && !Array.isArray(v) ? v : {};
  };
  const heard = Object.fromEntries(Object.entries(of("notify")).flatMap(([k, v]) => (Array.isArray(v) ? [[k, v.filter((x): x is string => typeof x === "string")]] : [])));
  for (const [scope, until] of Object.entries(of("notify.mute"))) if (until === null || (typeof until === "number" && until > now)) heard[scope] = [];
  return heard;
}

/** Whom a being hears each cause from: its `notify.from` setting (src/notifications.ts `heardFrom`). */
function notifyFrom(device: Device, being: string): Record<string, string> {
  const prefs = device.world.state(being)?.props.prefs;
  const settings = typeof prefs === "string" ? device.world.state(prefs)?.props.settings : undefined;
  const v = typeof settings === "object" && settings !== null && !Array.isArray(settings) ? settings["notify.from"] : undefined;
  return typeof v === "object" && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string")) : {};
}

function depthFrom(url: URL): number {
  return whole(url, "depth", 1, 6);
}

export function api(served: Served): (req: Request) => Promise<Response> {
  const deviceFrom = (url: URL): Device => {
    const name = url.searchParams.get("device");
    if (name !== null && name === served.hosted?.device.name) return served.hosted.device;
    const device = name === null ? undefined : served.devices.get(name);
    if (!device) throw new BadRequest(`no device ${String(name)}`);
    return device;
  };

  const readerFrom = (url: URL): { device: Device; reader: Identity } => {
    const device = deviceFrom(url);
    const as = param(url, "as");
    if (!device.beings.has(as)) throw new BadRequest(`${device.name} holds no key for ${as}`);
    return { device, reader: device.identity(as) };
  };

  /** A generic projection, by name, as ids and those things viewed to `depth`. */
  const project = async (device: Device, reader: Identity, url: URL): Promise<Projection> => {
    const fn = param(url, "fn");
    const n = whole(url, "n", 50, MAX_PAGE);
    const things = (ids: string[]): Projection => ({ ids, things: ids.map((i) => view(device, reader, i, depthFrom(url))) });
    switch (fn) {
      case "items":
        return things(items(device, reader, param(url, "scope")));
      case "page": {
        const kinds = url.searchParams.get("kinds");
        const p = await page(device, reader, param(url, "scope"), url.searchParams.get("after") ?? undefined, n, kinds === null || kinds === "" ? null : kinds.split(","));
        return { ...things(p.ids), next: p.next };
      }
      case "feed":
        return things(feed(device, reader, param(url, "scope"), param(url, "rel"), n, listOf(url, "places"), listOf(url, "also")));
      case "chain":
        return things(chain(device, param(url, "scope"), param(url, "rel")));
      case "backlinks":
        return things(backlinks(device, param(url, "scope"), url.searchParams.get("rel") ?? undefined));
      case "held":
        return things(device.heldOfKind(param(url, "kind")));
      case "markers": {
        const before = url.searchParams.get("before");
        const list = markers(device, reader, param(url, "scope"), param(url, "prop"), before === null ? undefined : whole(url, "before", 0, Number.MAX_SAFE_INTEGER));
        return { ...things(list.map((m) => m.by)), values: Object.fromEntries(list.map((m) => [m.by, m.value])) };
      }
      case "mutual":
        return things(mutual(device, param(url, "scope"), param(url, "rel")));
      case "graph": {
        const g = graph(device, reader, param(url, "scope"), param(url, "kind"), param(url, "rel"));
        return { ...things(g.nodes), edges: g.edges, outside: g.outside };
      }
      case "search": {
        const sort = url.searchParams.get("sort") ?? "relevance";
        if (!SORTS.includes(sort as SearchSort)) throw new BadRequest(`sort must be one of ${SORTS.join(", ")}`);
        const cursor = url.searchParams.get("cursor");
        const answer = search(device, reader, { text: url.searchParams.get("q") ?? "", filters: filtersFrom(url), sort: sort as SearchSort, n, ...(cursor === null ? {} : { cursor }) }, (id) => score(device, reader, id, "vote") + (tally(device, reader, id, "like")["1"] ?? 0));
        return { ...things(answer.hits.map((h) => h.id)), hits: answer.hits, next: answer.next };
      }
      case "notifications": {
        const raw = url.searchParams.get("defaults");
        const defaults: unknown = raw === null ? ["*"] : JSON.parse(raw);
        if (!Array.isArray(defaults) || !defaults.every((d): d is string => typeof d === "string")) throw new BadRequest("defaults must be a list of causes");
        const within = url.searchParams.get("in");
        const kinds: unknown = within === null ? [] : JSON.parse(within);
        if (!Array.isArray(kinds) || !kinds.every((d): d is string => typeof d === "string")) throw new BadRequest("in must be a list of kinds");
        const list = notices(device, reader, { n, settings: notifySettings(device, beingOf(reader), Date.now()), defaults, within: kinds, from: notifyFrom(device, beingOf(reader)) });
        return { ...things(list.map((x) => x.item)), notices: list };
      }
      case "unreads": {
        const list = (k: string): string[] => {
          const raw = url.searchParams.get(k);
          const v: unknown = raw === null || raw === "" ? [] : JSON.parse(raw);
          if (!Array.isArray(v) || !v.every((d): d is string => typeof d === "string")) throw new BadRequest(`${k} must be a list of ids`);
          return v;
        };
        const scopes = list("scopes");
        if (scopes.length > MAX_PAGE) throw new BadRequest(`at most ${String(MAX_PAGE)} scopes`);
        const found = { ...unreads(device, reader, scopes), ...unreadOfKinds(device, reader, list("kinds")) };
        return { ...things(Object.keys(found)), unreads: found };
      }
      case "profiles":
        return { ids: [], things: [], profiles: profilesIn(device, reader, param(url, "scope")) };
      case "edits":
        return { ids: [], things: [], versions: edits(device, reader, param(url, "scope"), param(url, "prop")) };
      case "audit":
        return { ids: [], things: [], audit: audit(device, reader, param(url, "scope"), n) };
      case "trends":
        return { ids: [], things: [], trends: trends(device, reader, Date.now() - whole(url, "days", 7, 365) * 86_400_000, n) };
      default:
        throw new BadRequest(`no projection ${fn}`);
    }
  };

  const route = async (req: Request, url: URL): Promise<Response> => {
    const hosted = served.hosted;
    const named = url.searchParams.get("device");
    if (hosted !== undefined && named !== null && named === hosted.device.name) {
      const as = url.searchParams.get("as");
      if (as === null || url.pathname === "/api/meet" || !(await hosted.mayActAs(req, as))) return failure(url, "sign in as that being first", 403);
    }
    switch (url.pathname) {
      case "/api/devices":
        return json({ devices: [...served.devices.values()].map((d) => here(d)), directory: served.directory.entries });
      case "/api/here":
        return json(here(deviceFrom(url)));
      case "/api/view": {
        const { device, reader } = readerFrom(url);
        return json(view(device, reader, param(url, "scope"), depthFrom(url)));
      }
      case "/api/things": {
        const { device, reader } = readerFrom(url);
        // No ids is a question too, with nothing to answer; a request without the parameter isn't.
        const asked = url.searchParams.get("ids");
        if (asked === null) throw new BadRequest("missing ids");
        const ids = asked === "" ? [] : asked.split(",");
        if (ids.length > MAX_PAGE) throw new BadRequest(`at most ${String(MAX_PAGE)} ids`);
        return json(ids.map((id) => view(device, reader, id, depthFrom(url))));
      }
      case "/api/project": {
        const { device, reader } = readerFrom(url);
        return json(await project(device, reader, url));
      }
      case "/api/blob": {
        const { device, reader } = readerFrom(url);
        const scope = param(url, "scope");
        // A device holds scopes for each of its beings; the bytes go only to a reader of the scope they're attached to.
        if (!device.world.canRead(scope, device.world.proveSession(reader.key))) return json({ error: "no such blob here" }, 404);
        await device.fetchBlobs(scope, reader);
        const typed = device.world.state(scope);
        const ref = typed?.props[param(url, "prop")];
        // `blob` names the bytes asked for; once the prop holds others, these aren't served from it, so an answer for one hash is always the same bytes.
        const hash = url.searchParams.get("blob");
        const held = typeof ref === "object" && ref !== null && !Array.isArray(ref) ? ref.blob : undefined;
        if (hash !== null && hash !== held) return json({ error: "that picture was replaced" }, 404);
        const bytes = ref === undefined ? undefined : device.world.openBlob(scope, ref);
        // Each blob is served as the type it was attached with, sandboxed; markup and script types as plain text, so no upload runs as a page of this node.
        const named = typeof ref === "object" && ref !== null && !Array.isArray(ref) && typeof ref.type === "string" && MEDIA_TYPE.test(ref.type) ? ref.type : "application/octet-stream";
        const type = /^(text\/(html|xml|javascript)|application\/(xhtml\+xml|xml|javascript|ecmascript))$/i.test(named) ? "text/plain; charset=utf-8" : named;
        const name = url.searchParams.get("name");
        const headers: Record<string, string> = { "content-type": type, "cache-control": hash === null ? "max-age=3600" : "private, max-age=31536000, immutable", "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox" };
        if (name !== null) headers["content-disposition"] = `${url.searchParams.get("download") === "1" ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(name)}`;
        if (bytes === undefined) return json({ error: "no such blob here" }, 404);
        headers["accept-ranges"] = "bytes";
        // A media element asks for parts of a file to seek in it.
        const range = byteRange(req.headers.get("range"), bytes.length);
        if (range === "unsatisfiable") return new Response(null, { status: 416, headers: { ...headers, "content-range": `bytes */${String(bytes.length)}` } });
        if (range === null) return new Response(new Blob([new Uint8Array(bytes)]), { headers });
        return new Response(new Blob([new Uint8Array(bytes.subarray(range.from, range.to + 1))]), { status: 206, headers: { ...headers, "content-range": `bytes ${String(range.from)}-${String(range.to)}/${String(bytes.length)}` } });
      }
      case "/api/attach": {
        if (req.method !== "POST") return failure(url, "POST only", 405);
        const device = deviceFrom(url);
        const as = param(url, "as");
        if (!device.beings.has(as)) throw new BadRequest(`${device.name} holds no key for ${as}`);
        const type = param(url, "type");
        if (!MEDIA_TYPE.test(type)) throw new BadRequest("type must be a media type");
        if (Number(req.headers.get("content-length") ?? "0") > MAX_UPLOAD) return failure(url, `That file is larger than this node takes (${String(MAX_UPLOAD / 1024 / 1024)} MB).`, 413);
        const bytes = new Uint8Array(await req.arrayBuffer());
        if (bytes.byteLength > MAX_UPLOAD) return failure(url, `That file is larger than this node takes (${String(MAX_UPLOAD / 1024 / 1024)} MB).`, 413);
        return json(attachBytes(device, as, param(url, "scope"), param(url, "prop"), bytes, type));
      }
      case "/api/preview": {
        readerFrom(url);
        if (served.previews === undefined) return json({ ok: false, reason: "this node doesn't make link previews" });
        return json(await served.previews.page(param(url, "url")));
      }
      case "/api/preview/image": {
        readerFrom(url);
        if (served.previews === undefined) return json({ error: "this node doesn't make link previews" }, 404);
        const got = await served.previews.image(param(url, "url"));
        return got.ok ? new Response(new Blob([new Uint8Array(got.bytes)]), { headers: { "content-type": got.type, "cache-control": "max-age=3600", "x-content-type-options": "nosniff" } }) : json({ error: got.reason }, 404);
      }
      case "/api/act": {
        if (req.method !== "POST") return failure(url, "POST only", 405);
        const device = deviceFrom(url);
        const as = param(url, "as");
        if (!device.beings.has(as)) throw new BadRequest(`${device.name} holds no key for ${as}`);
        return json(await perform(device, as, parseAction(await req.json())));
      }
      case "/api/invite": {
        if (req.method !== "POST") return failure(url, "POST only", 405);
        if (served.hosted === undefined) return failure(url, "this node makes no invites", 404);
        const device = deviceFrom(url);
        const as = param(url, "as");
        if (!device.beings.has(as)) throw new BadRequest(`${device.name} holds no key for ${as}`);
        const b = (await req.json()) as Record<string, unknown>;
        if (typeof b.scope !== "string") throw new BadRequest("missing scope");
        const scope = b.scope;
        if (!holdsAdmin(device, as, scope)) return json({ ok: false, reason: "only an admin of this space can invite to it" }, 403);
        if (served.hosted.paused(scope)) return json({ ok: false, reason: "invites to this space are paused" }, 403);
        const roles = b.roles === undefined ? MEMBERSHIP : Array.isArray(b.roles) && b.roles.length > 0 && b.roles.every((r): r is string => typeof r === "string" && r !== "") ? b.roles : null;
        if (roles === null) throw new BadRequest("roles must be a list of role names");
        const name = device.world.state(scope)?.props.name;
        const link = await served.hosted.inviteLink(as, {
          lasts: typeof b.lasts === "number" ? b.lasts : LIFETIME.invite,
          maxUses: typeof b.maxUses === "number" ? b.maxUses : 1,
          grants: roles.map((role) => ({ scope, role, until: null })),
          to: typeof name === "string" ? name : null,
        });
        return json({ ok: true, link, lasts: typeof b.lasts === "number" ? b.lasts : LIFETIME.invite });
      }
      case "/api/invites": {
        if (served.hosted === undefined) return json({ error: "this node makes no invites" }, 404);
        const { device, reader } = readerFrom(url);
        const scope = param(url, "scope");
        if (!holdsAdmin(device, beingOf(reader), scope)) return json({ error: "only an admin of this space can see its invites" }, 403);
        const until = device.world.state(scope)?.props.invitesPaused;
        const invites = (await served.hosted.invitesTo(scope)).map((i) => ({ ...i, by: i.by === null ? null : { id: i.by, name: nameOf(device, i.by, reader) } }));
        return json({ ok: true, invites, paused: typeof until === "number" && served.hosted.paused(scope) ? until : null });
      }
      case "/api/invites/revoke": {
        if (req.method !== "POST") return failure(url, "POST only", 405);
        if (served.hosted === undefined) return failure(url, "this node makes no invites", 404);
        const { device, reader } = readerFrom(url);
        const b = (await req.json()) as Record<string, unknown>;
        if (typeof b.scope !== "string" || typeof b.id !== "string") throw new BadRequest("missing scope or id");
        if (!holdsAdmin(device, beingOf(reader), b.scope)) return json({ ok: false, reason: "only an admin of this space can revoke its invites" }, 403);
        return (await served.hosted.revokeInviteTo(b.scope, b.id)) ? json({ ok: true }) : json({ ok: false, reason: "there's no such invite to this space" }, 404);
      }
      case "/api/meet": {
        if (req.method !== "POST") return failure(url, "POST only", 405);
        const a = deviceFrom(url);
        const other = served.devices.get(param(url, "with"));
        if (!other) throw new BadRequest("no such device to meet");
        const [mine] = a.beings.values();
        const [theirs] = other.beings.values();
        if (!mine || !theirs) throw new BadRequest("both devices need a being to read as");
        return json({ ok: true, moved: a.meet(other, mine, theirs) });
      }
      case "/api/signal": {
        if (req.method !== "POST") return failure(url, "POST only", 405);
        const { device, reader } = readerFrom(url);
        const b: unknown = await req.json();
        const o = typeof b === "object" && b !== null && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
        if (typeof o.scope !== "string" || o.scope === "") throw new BadRequest("missing scope");
        if (typeof o.payload !== "object" || o.payload === null || Array.isArray(o.payload)) throw new BadRequest("payload must be an object");
        if (JSON.stringify(o.payload).length > MAX_SIGNAL) throw new BadRequest(`a signal's payload is at most ${String(MAX_SIGNAL)} bytes`);
        device.signal(reader, o.scope, o.payload as JsonObject);
        return json({ ok: true });
      }
      case "/api/signals": {
        const { device, reader } = readerFrom(url);
        const scopes = param(url, "scopes").split(",");
        if (scopes.length > MAX_PAGE) throw new BadRequest(`at most ${String(MAX_PAGE)} scopes`);
        const signals = await Promise.all(scopes.map(async (scope) => [scope, (await device.signals(scope, reader)).map((s) => ({ by: s.as ?? `key:${s.key}`, at: s.at, payload: s.payload }))] as const));
        return json({ signals: Object.fromEntries(signals) });
      }
      case "/api/events": {
        const device = deviceFrom(url);
        let stop = (): void => undefined;
        const stream = new ReadableStream<string>({
          start(controller) {
            controller.enqueue("retry: 1000\n\n");
            const off = device.onChange(() => {
              controller.enqueue("data: change\n\n");
            });
            // A signal changes nothing a read of the replica answers, so it is an event of its own, naming its scope.
            const offSignals = device.onSignal((scope) => {
              controller.enqueue(`event: signal\ndata: ${scope}\n\n`);
            });
            stop = () => {
              off();
              offSignals();
            };
          },
          cancel() {
            stop();
          },
        });
        return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
      }
      default:
        return json({ error: "not found" }, 404);
    }
  };

  return async (req) => {
    const url = new URL(req.url);
    const speaks = Number(url.searchParams.get("api") ?? 1);
    if (!(speaks >= UI_API.oldest && speaks <= UI_API.speaks)) return json({ error: "update required", api: UI_API }, UPDATE_REQUIRED);
    try {
      return await route(req, url);
    } catch (e) {
      if (e instanceof BadRequest || e instanceof ActionError || e instanceof DeviceError || e instanceof LinkError || e instanceof SyntaxError) return failure(url, e.message, 400);
      console.error(e);
      return failure(url, e instanceof Error ? e.message : String(e), 500);
    }
  };
}
