/** What the viewer may do with something, so only that is offered. The server decides again when they do it. */
import type { Key } from "../../client/index.ts";
import { shared, type App } from "../compose.tsx";
import { createView } from "../live.ts";

/** Of `acts` (`invite`, `moderate`, `write`, …), those the viewer may do with `thing`. */
export function createMay<A extends string>(app: App, thing: () => Key | null, acts: readonly A[]): (act: A) => boolean {
  const view = createView<{ act: string; yes: boolean }>(app.client, () => { const t = thing(); return t === null ? null : { view: "may", args: { thing: t, acts: [...acts] } }; });
  return (act) => view.rows().some((r) => r.act === act && r.yes);
}

/** Whether the server said that the viewer may not: false while it isn't known. */
export function createMayNot(app: App, thing: () => Key | null, act: string): () => boolean {
  const view = createView<{ act: string; yes: boolean }>(app.client, () => { const t = thing(); return t === null ? null : { view: "may", args: { thing: t, acts: [act] } }; });
  return () => view.current() && !view.rows().some((r) => r.act === act && r.yes);
}

/** What the viewer may do with the space, where it's a community. */
export const mayHere = shared((app) => createMay(app, () => (app.space.item?.is?.community === undefined ? null : app.space.thing), ["add", "edit", "expel", "invite", "manage", "moderate", "roles", "style"]));
