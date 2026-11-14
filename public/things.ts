/** Reading what a thing's view carries: its text, title, marks and roles. Pure functions over the view's data. */
import type { Thing } from "../src/views.ts";
import { blockOf, toMarkdown } from "../src/blocks.ts";

export type { Thing };
export type { Typed } from "../src/kinds.ts";

export function textOf(t: Thing): string {
  return t.typed?.kind === "message" ? t.typed.text : t.typed?.kind === "block" ? t.typed.text : "";
}

/** What a markdown reader draws an item's words from: its text, and a block's type as the markdown for it. */
export function markdownOf(t: Thing): string {
  return t.typed?.kind === "block" ? toMarkdown(blockOf({ ...t.props, text: t.typed.text })) : textOf(t);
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
  const d = new Date(at);
  return d.toLocaleDateString([], d.getFullYear() === new Date().getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

export function clock(at: number | undefined): string {
  return at === undefined ? "" : new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Beings holding a role in a thing: principals that aren't `*`, keys or `role@scope`, with at least one role left (a revoke leaves an empty entry). */
export function beingsIn(t: Thing): (NonNullable<Thing["owner"]> & { roles: string[] })[] {
  return (t.roles ?? []).filter((r) => r.roles.length > 0 && r.principal.id !== "*" && !r.principal.id.includes("@") && !r.principal.id.startsWith("key:")).map((r) => ({ ...r.principal, roles: r.roles }));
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

/**
 * What an item includes in its place, when it is an inclusion: an item born in a container whose
 * only content is a reference (`includes`) to another item, its author's or anyone else's. Whoever
 * may read the container sees that something was included, by whom and when; whether they see the
 * included item is decided by that item's own readers. Reposts, crossposts, shares, playlist and
 * board entries are inclusions.
 */
export function inclusion(t: Thing): string | null {
  if (textOf(t) !== "" || (t.typed?.kind === "message" && (t.typed.image !== null || t.typed.attachments.length > 0))) return null;
  return t.relations?.find((r) => r.rel === "includes")?.to.id ?? null;
}
