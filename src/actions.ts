/**
 * What anyone can do to anything. Each action is written once and takes scope ids; none of them
 * knows what kind of thing it acts on, and no platform has actions of its own. A timeline, a channel
 * server, a forum or a notes vault is these actions with particular inputs. Kind-specific rules (a
 * game's moves) are the kind's own verbs, reached through `verb`, and judged by the core.
 */
import { DeviceError, type Device, type JsonObject, type LoroChange } from "./device.ts";
import { LinkError } from "./link.ts";
import { items } from "./views.ts";

export type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

export interface Relation {
  rel: string;
  to: string;
}

/**
 * Who may do what to a new thing: principals as the core takes them (a being, `*`, `role@scope`,
 * `read@related:contains`). `until` (ms since the epoch) ends the read grants.
 */
export interface Access {
  readers: string[];
  writers: string[];
  admins: string[];
  until: number | null;
  /**
   * Whether readers of what contains it read it too (the container it's born in, and any that relates
   * to it by `contains`); true when absent. False: its own readers are all its readers, as a record
   * anyone may add to a place but only some may see (who follows a channel).
   */
  containerReads?: boolean;
}

export type Action =
  /** A new thing; with `in`, born in that container in the same op. */
  | ({ do: "make"; kind: string; in: string | null; props: Record<string, Json>; relations: Relation[] } & Access)
  | { do: "relate"; scope: string; rel: string; to: string }
  | { do: "unrelate"; scope: string; rel: string; to: string }
  | { do: "grant"; scope: string; principal: string; role: string; until: number | null }
  | { do: "revoke"; scope: string; principal: string; role: string; deny: boolean }
  | { do: "set"; scope: string; prop: string; value: Json }
  | { do: "edit"; scope: string; prop: string; index: number; deleteCount: number; insert: string }
  | { do: "change"; scope: string; prop: string; changes: LoroChange[] }
  | { do: "attach"; scope: string; prop: string; base64: string; type: string }
  | { do: "copy"; scope: string; in: string | null }
  | { do: "verb"; scope: string; verb: string; args: Record<string, Json> }
  | { do: "fetch"; scope: string }
  | { do: "invite"; target: string; recipient: string; roles: string[] };

export type Outcome = { ok: true; made?: string } | { ok: false; reason: string };

export class ActionError extends Error {}

/** How deep `copy` goes into things born inside what it copies. */
const COPY_DEPTH = 4;

export async function perform(device: Device, as: string, action: Action): Promise<Outcome> {
  const who = device.identity(as);
  try {
    switch (action.do) {
      case "make": {
        const reads: JsonObject[] = [
          ...action.readers.map((principal) => ({ principal, role: "read" })),
          // Whatever contains it lets its own readers in, so putting a thing somewhere shares it there.
          // An item counts as related to the container it was born in, so this grant ends when the reads do.
          ...(action.containerReads === false ? [] : [{ principal: "read@related:contains", role: "read" }]),
        ];
        const grants: JsonObject[] = [
          ...(action.until === null ? reads : []),
          ...action.writers.map((principal) => ({ principal, role: "write" })),
          ...action.admins.map((principal) => ({ principal, role: "admin" })),
        ];
        const args: JsonObject = { props: action.props, grants, relations: action.relations.map((r) => ({ rel: r.rel, to: r.to })) };
        if (action.in !== null) args.in = action.in;
        const timed = action.until === null ? [] : reads.map((g) => ({ ...g, until: action.until }));
        const made = device.create(who, action.kind, args, timed);
        return made.ok ? { ok: true, made: made.id } : made;
      }
      case "relate":
      case "unrelate":
        return judged(device, action.scope, device.act(who, action.scope, action.do, { rel: action.rel, to: action.to }));
      case "grant": {
        const args: JsonObject = { principal: action.principal, role: action.role };
        if (action.until !== null) args.until = action.until;
        return judged(device, action.scope, device.act(who, action.scope, "grant", args));
      }
      case "revoke":
        return judged(device, action.scope, device.act(who, action.scope, "revoke", { principal: action.principal, role: action.role, deny: action.deny }));
      case "set":
        return judged(device, action.scope, device.act(who, action.scope, "set", { prop: action.prop, value: action.value }));
      case "edit":
        return judged(device, action.scope, device.editText(who, action.scope, action.prop, action.index, action.deleteCount, action.insert));
      case "change":
        return judged(device, action.scope, device.changeLoro(who, action.scope, action.prop, action.changes));
      case "attach":
        return attachBytes(device, as, action.scope, action.prop, Uint8Array.from(atob(action.base64), (c) => c.charCodeAt(0)), action.type);
      case "copy":
        return await copy(device, as, action.scope, action.in, COPY_DEPTH);
      case "verb":
        return judged(device, action.scope, device.act(who, action.scope, action.verb, action.args));
      case "fetch":
        return (await device.fetch(action.scope, who)) ? { ok: true } : { ok: false, reason: "the relay won't serve it to you" };
      case "invite":
        await device.invite(who, action.target, action.recipient, action.roles);
        return { ok: true };
    }
  } catch (e) {
    if (e instanceof DeviceError || e instanceof LinkError || e instanceof ActionError) return { ok: false, reason: e.message };
    // The core reports refusals it can't express as a rejected op (an unheld scope, bad Loro input) by throwing strings.
    if (typeof e === "string") return { ok: false, reason: e };
    throw e;
  }
}

/** Attaches bytes to `scope` as `prop`, as `as`: the `attach` action, for bytes that arrive as they are rather than as base64. */
export function attachBytes(device: Device, as: string, scope: string, prop: string, bytes: Uint8Array, type: string): Outcome {
  try {
    return judged(device, scope, device.attach(device.identity(as), scope, prop, bytes, type));
  } catch (e) {
    if (e instanceof DeviceError || e instanceof LinkError || e instanceof ActionError) return { ok: false, reason: e.message };
    if (typeof e === "string") return { ok: false, reason: e };
    throw e;
  }
}

/**
 * A new thing with another's kind, props and relations, and copies of what was born in it, as the
 * copier. History, roles and Loro documents aren't copied; access is the copier's to give.
 */
async function copy(device: Device, as: string, scope: string, into: string | null, depth: number): Promise<Outcome> {
  const s = device.world.state(scope);
  if (!s?.ready) return { ok: false, reason: "can't copy what isn't held here" };
  // `order` names the source's own children; the copy gets an order of its copies instead.
  const plain = Object.fromEntries(Object.entries(s.props).filter(([k, v]) => k !== "order" && isJson(v))) as Record<string, Json>;
  const made = await perform(device, as, {
    do: "make",
    kind: s.kind,
    in: into,
    props: plain,
    relations: s.relations.map((r) => ({ rel: r.rel, to: r.to })),
    readers: into === null ? [] : [`read@${into}`],
    writers: [],
    admins: [],
    until: null,
  });
  if (!made.ok || made.made === undefined || depth <= 1) return made;
  const who = device.identity(as);
  const copies: string[] = [];
  for (const child of items(device, who, scope)) {
    if (device.world.belongsIn(child) !== true) continue;
    const c = await copy(device, as, child, made.made, depth - 1);
    if (!c.ok) return c;
    if (c.made !== undefined) copies.push(c.made);
  }
  // Copies are made within the same moment, and items of the same moment order by id.
  if (copies.length > 1) {
    const ordered = await perform(device, as, { do: "set", scope: made.made, prop: "order", value: copies });
    if (!ordered.ok) return ordered;
  }
  return made;
}

/** The core decides whether an op took effect; this reads its verdict back. */
function judged(device: Device, scope: string, op: string): Outcome {
  const state = device.world.state(scope);
  const reason = state?.rejected[op];
  if (reason !== undefined) return { ok: false, reason };
  if (state?.waiting.includes(op)) return { ok: false, reason: "waiting for something it depends on" };
  return { ok: true };
}

// --- Parsing actions from outside ------------------------------------------------------------------

type Obj = Record<string, unknown>;

function field(o: Obj, k: string): unknown {
  if (!(k in o)) throw new ActionError(`missing ${k}`);
  return o[k];
}

function str(o: Obj, k: string): string {
  const v = field(o, k);
  if (typeof v !== "string" || v === "") throw new ActionError(`${k} must be a non-empty string`);
  return v;
}

function text(o: Obj, k: string): string {
  const v = field(o, k);
  if (typeof v !== "string") throw new ActionError(`${k} must be a string`);
  return v;
}

function int(o: Obj, k: string): number {
  const v = field(o, k);
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw new ActionError(`${k} must be a whole number`);
  return v;
}

function optional<T>(o: Obj, k: string, fallback: T, read: (o: Obj, k: string) => T): T {
  return o[k] === undefined || o[k] === null ? fallback : read(o, k);
}

function strs(o: Obj, k: string): string[] {
  const v = field(o, k);
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === "string" && x !== "")) throw new ActionError(`${k} must be a list of strings`);
  return v;
}

export function isJson(v: unknown): v is Json {
  if (v === null || typeof v === "string" || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(isJson);
  if (typeof v === "object") return Object.values(v).every(isJson);
  return false;
}

function json(o: Obj, k: string): Json {
  const v = field(o, k);
  if (!isJson(v)) throw new ActionError(`${k} must be plain JSON`);
  return v;
}

function jsonObject(o: Obj, k: string): Record<string, Json> {
  const v = json(o, k);
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new ActionError(`${k} must be an object`);
  return v;
}

function object(v: unknown, what: string): Obj {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new ActionError(`${what} must be an object`);
  return v as Obj;
}

function relations(o: Obj, k: string): Relation[] {
  const v = field(o, k);
  if (!Array.isArray(v)) throw new ActionError(`${k} must be a list`);
  return v.map((r) => {
    const x = object(r, "a relation");
    return { rel: str(x, "rel"), to: str(x, "to") };
  });
}

function loroChange(v: unknown): LoroChange {
  const o = object(v, "a change");
  const value = (): Json => json(o, "value");
  if (typeof o.map === "string") return "delete" in o ? { map: o.map, delete: str(o, "delete") } : { map: o.map, set: str(o, "set"), value: value() };
  if (typeof o.counter === "string") {
    if (typeof o.add !== "number") throw new ActionError("a counter change needs add");
    return { counter: o.counter, add: o.add };
  }
  if (typeof o.list === "string") return "push" in o ? { list: o.list, push: json(o, "push") } : { list: o.list, insert: int(o, "insert"), value: value() };
  if (typeof o.movableList === "string") {
    if ("move" in o) return { movableList: o.movableList, move: int(o, "move"), to: int(o, "to") };
    if ("delete" in o) return { movableList: o.movableList, delete: int(o, "delete") };
    return "push" in o ? { movableList: o.movableList, push: json(o, "push") } : { movableList: o.movableList, insert: int(o, "insert"), value: value() };
  }
  throw new ActionError("a change must name a map, list, movableList or counter");
}

function base64(o: Obj, k: string): string {
  const v = str(o, k);
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(v) || v.length % 4 !== 0) throw new ActionError(`${k} must be base64`);
  return v;
}

function until(o: Obj): number | null {
  return optional(o, "until", null, int);
}

export function parseAction(v: unknown): Action {
  const o = object(v, "an action");
  const kind = str(o, "do");
  switch (kind) {
    case "make":
      return {
        do: kind,
        kind: str(o, "kind"),
        in: optional<string | null>(o, "in", null, str),
        props: optional(o, "props", {}, jsonObject),
        relations: optional(o, "relations", [], relations),
        readers: optional(o, "readers", [], strs),
        writers: optional(o, "writers", [], strs),
        admins: optional(o, "admins", [], strs),
        until: until(o),
        ...(o.containerReads === false ? { containerReads: false } : {}),
      };
    case "relate":
    case "unrelate":
      return { do: kind, scope: str(o, "scope"), rel: str(o, "rel"), to: str(o, "to") };
    case "grant":
      return { do: kind, scope: str(o, "scope"), principal: str(o, "principal"), role: str(o, "role"), until: until(o) };
    case "revoke":
      return { do: kind, scope: str(o, "scope"), principal: str(o, "principal"), role: str(o, "role"), deny: o.deny === true };
    case "set":
      return { do: kind, scope: str(o, "scope"), prop: str(o, "prop"), value: json(o, "value") };
    case "edit":
      return { do: kind, scope: str(o, "scope"), prop: str(o, "prop"), index: int(o, "index"), deleteCount: int(o, "deleteCount"), insert: text(o, "insert") };
    case "change": {
      const changes = field(o, "changes");
      if (!Array.isArray(changes)) throw new ActionError("changes must be a list");
      return { do: kind, scope: str(o, "scope"), prop: str(o, "prop"), changes: changes.map(loroChange) };
    }
    case "attach":
      return { do: kind, scope: str(o, "scope"), prop: str(o, "prop"), base64: base64(o, "base64"), type: str(o, "type") };
    case "copy":
      return { do: kind, scope: str(o, "scope"), in: optional<string | null>(o, "in", null, str) };
    case "verb":
      return { do: kind, scope: str(o, "scope"), verb: str(o, "verb"), args: jsonObject(o, "args") };
    case "fetch":
      return { do: kind, scope: str(o, "scope") };
    case "invite":
      return { do: kind, target: str(o, "target"), recipient: str(o, "recipient"), roles: strs(o, "roles") };
    default:
      throw new ActionError(`unknown action ${kind}`);
  }
}
