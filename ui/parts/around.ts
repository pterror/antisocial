/** Who is around: what each person says they're doing, as far as they let the viewer know. */
import { createMemo } from "solid-js";
import type { Json, Key } from "../../client/index.ts";
import { shared, type App, type Of } from "../compose.tsx";
import { createView } from "../live.ts";

/** What a status can be as others see it. */
export type Status = "online" | "idle" | "dnd" | "offline";
/** What a connection says it's doing, for each: the server's own word for being there is `here`. */
export const DOING: Readonly<Record<Status, string>> = { online: "here", idle: "idle", dnd: "dnd", offline: "offline" };

declare module "../compose.tsx" {
  interface Loans {
    /** The composition shows who's around: the statuses the viewer can choose. */
    statuses: readonly { status: string; label: string; note: string }[];
  }
}

const statusOf = (doing: Json | undefined): Status => (doing === undefined || doing === null || doing === "offline" ? "offline" : doing === "idle" || doing === "away" ? "idle" : doing === "dnd" ? "dnd" : "online");

/** The statuses of `people`, where the composition shows them; else null. */
export function createAround(app: App, of: Of, people: () => readonly Key[]): ((id: Key) => Status) | null {
  if (of.lent("statuses", app).length === 0) return null;
  const all = createMemo(() => [...new Set(people())].sort(), [], { equals: (a, b) => a.join() === b.join() });
  const view = createView<{ person: Key; doing: string }>(app.client, () => (all().length === 0 ? null : { view: "people", args: { people: all() } }), { hold: true });
  return (id) => statusOf(view.row(id)?.doing);
}

/** What the viewer chose to be seen as: one of the statuses, or `invisible`. */
export const chosenStatus = shared((app) => {
  const kept = app.setting("presence");
  return { get: (): string => { const v = kept.get(); return typeof v === "string" ? v : "online"; }, set: kept.set };
});
