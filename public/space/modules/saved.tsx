/**
 * Saving items for later (bookmarks): a container of the viewer's own that no one else reads, which
 * relates to each saved item by `saves`, found from the viewer's `saved` setting. Placed inside items
 * it is the button; placed in the layout, the list, newest saved first. A saved item stays the
 * author's: whether the viewer still sees it is its own readers' to say.
 */
import { createMemo, For, Show, type JSX } from "solid-js";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import type { Thing } from "../../things.ts";
import { Failed, useFailure, type Answered } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";

export const savedOptions = options({
  label: opt.text("Bookmark"),
  title: opt.text("Bookmarks"),
  empty: opt.text("Save posts for later. Bookmark posts to easily find them again in the future."),
});

export type SavedOptions = ReturnType<typeof savedOptions.decode>;
export const decodeSaved = (o: Obj): SavedOptions => savedOptions.decode(o);

export interface SavedNeeds {
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  things: (ids: readonly string[], depth: number) => Promise<Thing[]>;
  act: (action: Action) => Promise<Outcome>;
  /** The viewer's setting naming their saved container. */
  setting: { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  /** The viewer's saved container with its relations, as read for everything that shows it. */
  container: () => Thing | null;
  drawItem: (item: Thing, depth: number) => JSX.Element;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** The items saved, newest saved first. */
export const savedIn = (t: Thing | null): string[] => (t?.relations ?? []).filter((r) => r.rel === "saves").map((r) => r.to.id).reverse();

/** Saves or unsaves an item, making the viewer's saved container first if they have none. */
export async function toggleSaved(n: SavedNeeds, item: string): Promise<Outcome> {
  const held = n.setting.get();
  let id = typeof held === "string" ? held : null;
  if (id === null) {
    const made = await n.act(make("saved", {}));
    if (!made.ok) return made;
    if (made.made === undefined) return { ok: false, reason: "The node made no place for your bookmarks." };
    id = made.made;
    const kept = await n.setting.set(id);
    if (!kept.ok) return { ok: false, reason: "reason" in kept ? kept.reason : "Your bookmarks couldn't be kept." };
  }
  const on = savedIn(n.container()).includes(item);
  return n.act({ do: on ? "unrelate" : "relate", scope: id, rel: "saves", to: item });
}

export function saved(o: SavedOptions, n: SavedNeeds) {
  return {
    item: (item: Thing, depth: number) => (depth > 0 ? null : <Button o={o} n={n} item={item} />),
    draw: () => <List o={o} n={n} />,
  };
}

function Button(props: { o: SavedOptions; n: SavedNeeds; item: Thing }) {
  const saving = useFailure(`saved:${props.item.id}`);
  const on = () => savedIn(props.n.container()).includes(props.item.id);
  return (
    <span class="saved">
      <button type="button" class="saved-toggle" aria-pressed={on()} aria-label={props.o.label} onClick={() => { void saving.attempt(toggleSaved(props.n, props.item.id)); }}>
        {on() ? props.n.icon("bookmarked") : props.n.icon("bookmark")}
      </button>
      <Failed reason={saving.failed()} />
    </span>
  );
}

function List(props: { o: SavedOptions; n: SavedNeeds }) {
  const ids = createMemo(() => savedIn(props.n.container()), [], { equals: (a, b) => a.join() === b.join() });
  const items = createRead(props.n.changes, (joined: string, depth: number) => props.n.things(joined.split(" "), depth), () => (ids().length === 0 ? null : ([ids().join(" "), 2] as const)));
  return (
    <section class="saved-list" aria-label={props.o.title}>
      <header class="saved-head">
        <h2 class="saved-title">{props.o.title}</h2>
      </header>
      <Show when={ids().length > 0} fallback={<p class="empty saved-empty">{props.o.empty}</p>}>
        <ol class="items" aria-label={props.o.title}>
          <For each={(readyValue(items()) ?? []).filter((t) => t.held)}>{(t) => <li>{props.n.drawItem(t, 0)}</li>}</For>
        </ol>
      </Show>
    </section>
  );
}
