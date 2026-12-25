/** Those the viewer muted or blocked, whose things are folded away. */
import { createMemo, type Accessor } from "solid-js";
import type { Client, Key } from "../../client/index.ts";
import { shared } from "../compose.tsx";
import { createView } from "../live.ts";

export const createUnheard = (client: Client): Accessor<ReadonlySet<Key>> => {
  const refuses = createView<{ who: Key; until: string | null }>(client, () => ({ view: "mine", args: { of: "refuses" } }));
  const mutes = createView<{ who: Key; until: string | null }>(client, () => ({ view: "mine", args: { of: "mute" } }));
  return createMemo(() => new Set([...refuses.rows(), ...mutes.rows()].filter((r) => r.until == null || Date.parse(r.until) > Date.now()).map((r) => r.who)));
};

export const unheard = shared((app) => createUnheard(app.client));
