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

/** The new item's parts, from the source and the parts named, as the actions that make them; the provenance record is made in the new item once it exists. */
export function shareActions(o: ShareParts, source: Thing, from: { id: string; label: string } | null, into: string, title: string): { item: Make; provenance: (made: string) => Make | null } {
  const props: Record<string, Json> = {};
  for (const p of o.copy) {
    const v = source.props?.[p];
    if (v !== undefined) props[p] = v;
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
  return { item, provenance };
}
