/** Things placed in an item (related to by `contains`): a game, a list. What was only born in it (replies, marks, records) isn't placed. */
import { For, Show } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { Embed } from "../embed.tsx";

export interface EmbedsNeeds {
  act: (action: Action) => Promise<Outcome>;
  /** The being the viewer acts as. */
  me: () => string;
}

export function embeds(_o: unknown, n: EmbedsNeeds) {
  return { item: (item: Thing) => <Embeds n={n} item={item} /> };
}

function Embeds(props: { n: EmbedsNeeds; item: Thing }) {
  const placed = () => new Set((props.item.relations ?? []).filter((r) => r.rel === "contains").map((r) => r.to.id));
  const list = () => (props.item.contains ?? []).filter((c) => placed().has(c.id));
  return (
    <Show when={list().length > 0}>
      <div class="embeds">
        <For each={list()}>{(e) => <Embed n={props.n} t={e} />}</For>
      </div>
    </Show>
  );
}
