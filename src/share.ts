/**
 * Putting an item into another place as a new item, from the parts every kind of sharing is made of
 * (`share-to` in the UI, and any program that shares): the props copied, the relations to the
 * source, and the readers of a provenance record born in the new item. Values only; the caller acts.
 */
import type { Action, Json } from "./actions.ts";
import { make } from "./inputs.ts";
import type { Thing } from "./views.ts";

export interface ShareParts {
  copy: readonly string[];
  relate: readonly string[];
  /** Principals reading the provenance record; `{into}` is the place it's put in, `{from}` the place it came from. */
  provenance: readonly string[];
  title: boolean;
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
          props: { label: from?.label ?? "", at: source.at ?? 0 },
          readers: o.provenance.flatMap((p) => (p.includes("{from}") && from === null ? [] : [p.replaceAll("{into}", into).replaceAll("{from}", from?.id ?? "")])),
          relations: [{ rel: "source", to: source.id }],
        });
  return { item, provenance, bytes };
}
