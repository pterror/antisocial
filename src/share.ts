/**
 * Putting an item into another place as a new item, from the parts every kind of sharing is made of
 * (`share-to` in the UI, and any program that shares): the props copied, the relations to the
 * source, and the readers of a provenance record born in the new item: the values (`shareActions`),
 * and sharing by them as any program does (`share`).
 */
import type { Action, Json, Outcome } from "./actions.ts";
import { make } from "./inputs.ts";
import type { Thing } from "./views.ts";

export interface ShareParts {
  copy: readonly string[];
  relate: readonly string[];
  /** Principals reading the provenance record; `{into}` is the place it's put in, `{from}` the place it came from. */
  provenance: readonly string[];
  title: boolean;
  /** How the provenance record words the copy ("Forwarded"), where the sharer words it; empty for no word. */
  verb?: string;
}

type Make = Extract<Action, { do: "make" }>;

const isBlob = (v: Json | undefined): boolean => typeof v === "object" && v !== null && !Array.isArray(v) && typeof v.blob === "string" && typeof v.type === "string";

/** The files `attachments` declares, as they're kept: each with the blob prop its bytes are in. */
export const declared = (v: Json | undefined): { prop: string; name: string; decl: Json }[] =>
  Array.isArray(v) ? v.flatMap((a) => (typeof a === "object" && a !== null && !Array.isArray(a) && typeof a.prop === "string" ? [{ prop: a.prop, name: typeof a.name === "string" ? a.name : a.prop, decl: a }] : [])) : [];

/**
 * The new item's parts, from the source and the parts named, as the actions that make them; the
 * provenance record is made in the new item once it exists. `bytes` are the blob props whose bytes
 * are to be attached to it again: props a blob is kept in aren't copied as values.
 */
export function shareActions(o: ShareParts, source: Thing, from: { id: string; label: string } | null, into: string, title: string): { item: Make; provenance: (made: string) => Make | null; bytes: { prop: string; name: string }[] } {
  const props: Record<string, Json> = {};
  const bytes: { prop: string; name: string }[] = [];
  for (const p of o.copy) {
    const v = source.props?.[p];
    if (v === undefined) continue;
    if (isBlob(v)) bytes.push({ prop: p, name: p });
    else props[p] = v;
    if (p === "attachments") for (const a of declared(v)) if (!bytes.some((b) => b.prop === a.prop)) bytes.push({ prop: a.prop, name: a.name });
  }
  if (o.title && title !== "") props.title = title;
  if (props.text === undefined) props.text = "";
  const item = make("message", { in: into, props, readers: [`read@${into}`], relations: o.relate.map((rel) => ({ rel, to: source.id })) });
  const provenance = (made: string) =>
    o.provenance.length === 0
      ? null
      : make("provenance", {
          in: made,
          props: { label: from?.label ?? "", at: source.at ?? 0, ...(o.verb === undefined ? {} : { verb: o.verb }) },
          readers: o.provenance.flatMap((p) => (p.includes("{from}") && from === null ? [] : [p.replaceAll("{into}", into).replaceAll("{from}", from?.id ?? "")])),
          relations: [{ rel: "source", to: source.id }],
        });
  return { item, provenance, bytes };
}

/** What sharing does with, as any program would: act, read a blob as the sharer, attach bytes. */
export interface Sharing {
  act: (action: Action) => Promise<Outcome>;
  /** The bytes of `prop` on `scope` as the sharer may read them; null when they may not, or they aren't there. */
  bytes: (scope: string, prop: string) => Promise<Blob | null>;
  attach: (scope: string, prop: string, bytes: Blob) => Promise<Outcome>;
}

export type Shared = { ok: true; made: string; left: string[] } | { ok: false; reason: string };

/**
 * Shares `source` into `into` as the parts say: each blob read as the sharer and attached to the
 * copy again (a blob can't be attached by reference: CORE-FINDINGS 25); a file they may not read is
 * left out of the copy (and of its `attachments`) and named in `left`. Then the provenance record,
 * then the note, if any.
 */
export async function share(o: ShareParts, n: Sharing, source: Thing, from: { id: string; label: string } | null, into: string, title: string, note: string): Promise<Shared> {
  const { item, provenance, bytes } = shareActions(o, source, from, into, title);
  const read = await Promise.all(bytes.map(async (b) => ({ ...b, blob: await n.bytes(source.id, b.prop) })));
  const left = read.filter((b) => b.blob === null);
  const files = item.props.attachments;
  const kept = left.length === 0 || !Array.isArray(files) ? item : { ...item, props: { ...item.props, attachments: declared(files).filter((a) => !left.some((l) => l.prop === a.prop)).map((a) => a.decl) } };
  const made = await n.act(kept);
  if (!made.ok) return made;
  if (made.made === undefined) return { ok: false, reason: "The node made nothing." };
  for (const b of read) {
    if (b.blob === null) continue;
    const ref = source.props?.[b.prop];
    const type = typeof ref === "object" && ref !== null && !Array.isArray(ref) && typeof ref.type === "string" ? ref.type : b.blob.type;
    const attached = await n.attach(made.made, b.prop, b.blob.type === type ? b.blob : new Blob([b.blob], { type }));
    if (!attached.ok) return attached;
  }
  const record = provenance(made.made);
  if (record !== null) {
    const recorded = await n.act(record);
    if (!recorded.ok) return recorded;
  }
  if (note.trim() !== "") {
    const said = await n.act(make("message", { in: into, props: { text: note.trim() }, readers: [`read@${into}`] }));
    if (!said.ok) return said;
  }
  return { ok: true, made: made.made, left: left.map((l) => l.name) };
}
