/** Things placed in an item: a game, a list. */
import type { Session, Thing } from "../../api.ts";
import { Embed } from "../embed.tsx";

export interface EmbedsNeeds {
  s: Session;
}

export function embeds(_o: unknown, n: EmbedsNeeds) {
  return { item: [{ region: "body" as const, draw: (item: Thing) => <Embeds n={n} item={item} /> }] };
}

function Embeds(props: { n: EmbedsNeeds; item: Thing }) {
  const list = (props.item.contains ?? []).filter((c) => c.typed?.kind !== "message" && c.typed?.kind !== "mark");
  if (list.length === 0) return null;
  return (
    <div class="embeds">
      {list.map((e) => (
        <Embed key={e.id} s={props.n.s} t={e} />
      ))}
    </div>
  );
}
