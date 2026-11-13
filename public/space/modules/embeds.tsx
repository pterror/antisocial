/** Things placed in an item: a game, a list. */
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { Embed } from "../embed.tsx";

export interface EmbedsNeeds {
  act: (action: Action) => Promise<Outcome>;
  /** The being the viewer acts as. */
  me: () => string;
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
        <Embed key={e.id} n={props.n} t={e} />
      ))}
    </div>
  );
}
