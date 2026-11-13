/**
 * What anyone can do to anything. Each action is written once and takes scope ids; none of them
 * knows what kind of thing it acts on. Kind-specific rules (a game's moves) are the kind's own verbs,
 * reached through the one generic `verb` action, and judged by the core.
 */
import { DeviceError, type Device } from "./device.ts";

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

export type Action =
  | { do: "make"; kind: string; name: string; readers: string[]; writers: string[] }
  | { do: "post"; into: string; text: string; embed: string | null }
  | { do: "put"; thing: string; into: string }
  | { do: "take"; thing: string; from: string }
  | { do: "grant"; scope: string; principal: string; role: string }
  | { do: "revoke"; scope: string; principal: string; role: string }
  | { do: "set"; scope: string; prop: string; value: Json }
  | { do: "edit"; scope: string; prop: string; index: number; deleteCount: number; insert: string }
  | { do: "add"; scope: string; prop: string; list: string; value: Json }
  | { do: "verb"; scope: string; verb: string; args: Record<string, Json> }
  | { do: "fetch"; scope: string }
  | { do: "invite"; target: string; recipient: string; roles: string[] };

export type Outcome = { ok: true; made?: string } | { ok: false; reason: string };

export class ActionError extends Error {}

export async function perform(device: Device, as: string, action: Action): Promise<Outcome> {
  const who = device.identity(as);
  try {
    switch (action.do) {
      case "make": {
        const grants = [
          ...action.readers.map((principal) => ({ principal, role: "read" })),
          ...action.writers.map((principal) => ({ principal, role: "write" })),
          // Whatever contains it lets its own readers in, so putting a thing somewhere shares it there.
          { principal: "read@related:contains", role: "read" },
        ];
        const made = device.create(who, action.kind, { props: { name: action.name }, grants });
        return { ok: true, made };
      }
      case "post": {
        const message = device.create(who, "message", {
          in: action.into,
          props: { text: action.text },
          grants: [{ principal: `read@${action.into}`, role: "read" }, { principal: "read@related:contains", role: "read" }],
        });
        if (action.embed !== null) {
          const embedded = judged(device, message, device.act(who, message, "relate", { rel: "contains", to: action.embed }));
          if (!embedded.ok) return embedded;
        }
        // Pinned, so the container never lists a message its reader hasn't received.
        return withMade(judged(device, action.into, device.act(who, action.into, "relate", { rel: "contains", to: message, pin: true })), message);
      }
      case "put":
        return judged(device, action.into, device.act(who, action.into, "relate", { rel: "contains", to: action.thing }));
      case "take":
        return judged(device, action.from, device.act(who, action.from, "unrelate", { rel: "contains", to: action.thing }));
      case "grant":
      case "revoke":
        return judged(device, action.scope, device.act(who, action.scope, action.do, { principal: action.principal, role: action.role }));
      case "set":
        return judged(device, action.scope, device.act(who, action.scope, "set", { prop: action.prop, value: action.value }));
      case "edit":
        return judged(device, action.scope, device.editText(who, action.scope, action.prop, action.index, action.deleteCount, action.insert));
      case "add":
        return judged(device, action.scope, device.changeLoro(who, action.scope, action.prop, [{ list: action.list, push: action.value }]));
      case "verb":
        return judged(device, action.scope, device.act(who, action.scope, action.verb, action.args));
      case "fetch":
        return (await device.fetch(action.scope, who)) ? { ok: true } : { ok: false, reason: "the relay won't serve it to you" };
      case "invite":
        device.invite(who, action.target, action.recipient, action.roles);
        return { ok: true };
    }
  } catch (e) {
    if (e instanceof DeviceError || e instanceof ActionError) return { ok: false, reason: e.message };
    // The core reports refusals it can't express as a rejected op (an unheld scope, bad Loro input) by throwing strings.
    if (typeof e === "string") return { ok: false, reason: e };
    throw e;
  }
}

/** The core decides whether an op took effect; this reads its verdict back. */
function judged(device: Device, scope: string, op: string): Outcome {
  const state = device.world.state(scope);
  const reason = state?.rejected[op];
  if (reason !== undefined) return { ok: false, reason };
  if (state?.waiting.includes(op)) return { ok: false, reason: "waiting for something it depends on" };
  return { ok: true };
}

function withMade(o: Outcome, made: string): Outcome {
  return o.ok ? { ok: true, made } : o;
}

// --- Parsing actions from outside ------------------------------------------------------------------

function field(o: Record<string, unknown>, k: string): unknown {
  if (!(k in o)) throw new ActionError(`missing ${k}`);
  return o[k];
}

function str(o: Record<string, unknown>, k: string): string {
  const v = field(o, k);
  if (typeof v !== "string" || v === "") throw new ActionError(`${k} must be a non-empty string`);
  return v;
}

function text(o: Record<string, unknown>, k: string): string {
  const v = field(o, k);
  if (typeof v !== "string") throw new ActionError(`${k} must be a string`);
  return v;
}

function int(o: Record<string, unknown>, k: string): number {
  const v = field(o, k);
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0) throw new ActionError(`${k} must be a whole number`);
  return v;
}

function strs(o: Record<string, unknown>, k: string): string[] {
  const v = field(o, k);
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === "string" && x !== "")) throw new ActionError(`${k} must be a list of strings`);
  return v;
}

function isJson(v: unknown): v is Json {
  if (v === null || typeof v === "string" || typeof v === "boolean") return true;
  if (typeof v === "number") return Number.isFinite(v);
  if (Array.isArray(v)) return v.every(isJson);
  if (typeof v === "object") return Object.values(v).every(isJson);
  return false;
}

function json(o: Record<string, unknown>, k: string): Json {
  const v = field(o, k);
  if (!isJson(v)) throw new ActionError(`${k} must be plain JSON`);
  return v;
}

function object(v: unknown, what: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new ActionError(`${what} must be an object`);
  return v as Record<string, unknown>;
}

export function parseAction(v: unknown): Action {
  const o = object(v, "an action");
  const kind = str(o, "do");
  switch (kind) {
    case "make":
      return { do: kind, kind: str(o, "kind"), name: text(o, "name"), readers: strs(o, "readers"), writers: strs(o, "writers") };
    case "post": {
      const embed = field(o, "embed");
      if (embed !== null && (typeof embed !== "string" || embed === "")) throw new ActionError("embed must be a scope id or null");
      return { do: kind, into: str(o, "into"), text: str(o, "text"), embed };
    }
    case "put":
      return { do: kind, thing: str(o, "thing"), into: str(o, "into") };
    case "take":
      return { do: kind, thing: str(o, "thing"), from: str(o, "from") };
    case "grant":
    case "revoke":
      return { do: kind, scope: str(o, "scope"), principal: str(o, "principal"), role: str(o, "role") };
    case "set":
      return { do: kind, scope: str(o, "scope"), prop: str(o, "prop"), value: json(o, "value") };
    case "edit":
      return { do: kind, scope: str(o, "scope"), prop: str(o, "prop"), index: int(o, "index"), deleteCount: int(o, "deleteCount"), insert: text(o, "insert") };
    case "add":
      return { do: kind, scope: str(o, "scope"), prop: str(o, "prop"), list: str(o, "list"), value: json(o, "value") };
    case "verb": {
      const args = json(o, "args");
      if (typeof args !== "object" || args === null || Array.isArray(args)) throw new ActionError("args must be an object");
      return { do: kind, scope: str(o, "scope"), verb: str(o, "verb"), args };
    }
    case "fetch":
      return { do: kind, scope: str(o, "scope") };
    case "invite":
      return { do: kind, target: str(o, "target"), recipient: str(o, "recipient"), roles: strs(o, "roles") };
    default:
      throw new ActionError(`unknown action ${kind}`);
  }
}
