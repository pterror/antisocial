/** Those the viewer muted, blocked or restricted. */
import { createMemo, type Accessor } from "solid-js";
import type { Client, Key } from "../../client/index.ts";
import { shared } from "../compose.tsx";
import { createView } from "../live.ts";

interface Kept {
  who: Key;
  until: string | null;
}

/** The act that somebody restricted is kept from: putting things in what's the viewer's for others to see at once. */
const RESTRICTED = "openly";

const createRefused = (client: Client) => {
  const refuses = createView<Kept & { act: string }>(client, () => ({ view: "mine", args: { of: "refuses" } }));
  const mutes = createView<Kept>(client, () => ({ view: "mine", args: { of: "mute" } }));
  const whom = (rows: readonly Kept[]) => new Set(rows.filter((r) => r.until == null || Date.parse(r.until) > Date.now()).map((r) => r.who));
  const muted = createMemo(() => whom(mutes.rows()));
  const blocked = createMemo(() => whom(refuses.rows().filter((r) => r.act !== RESTRICTED)));
  const restricted = createMemo(() => whom(refuses.rows().filter((r) => r.act === RESTRICTED)));
  return { muted, blocked, restricted };
};

/** Those whose things are folded away. */
export const createUnheard = (client: Client): Accessor<ReadonlySet<Key>> => {
  const { muted, blocked } = createRefused(client);
  return createMemo(() => new Set([...muted(), ...blocked()]));
};

export const unheard = shared((app) => createUnheard(app.client));

/** Whether the viewer did each of these about somebody. */
export const refusedOf = shared((app) => {
  const r = createRefused(app.client);
  return { muted: (who: Key) => r.muted().has(who), blocked: (who: Key) => r.blocked().has(who), restricted: (who: Key) => r.restricted().has(who) };
});
