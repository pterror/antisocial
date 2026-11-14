/**
 * What the viewer hasn't read (src/unreads.ts `Unread`), and moving where they've read to. Placed in
 * the layout, a bar over the conversation saying how many came since when, with the way to mark it
 * read; inside items, a line before the first unread item. Both show what was unread when the place
 * was opened, as a chat does, while reading moves the position underneath. Its commands mark the
 * shown place read, or every place in the space.
 *
 * The read state itself (`createReadState`) is made once per space drawn by the wiring and handed to
 * whatever moves the position (a list reaching its newest item) or shows it (channel lists, a rail,
 * an inbox list).
 */
import { createEffect, createMemo, createSignal, For, on, onCleanup, Show, type JSX } from "solid-js";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import type { Position, Unread } from "../../../src/unreads.ts";
import { titleOf, type Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import type { Answered } from "../../failure.tsx";
import { Failed, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";

export const unreadsOptions = options({
  /** The bar's words: `{count}` how many, `{time}` when the first of them came; none, no bar. */
  bar: opt.text("{count} new messages since {time}"),
  /** Said instead of `{count}` past what's counted. */
  many: opt.text("{count}+"),
  mark: opt.text("Mark As Read"),
  /** Whether its keys (mark the place read, mark the space read) are bound. */
  keys: opt.bool(true),
  /** The words on the line before the first unread item; none, no line. */
  line: opt.text("New"),
  /** For the inbox list: kinds of place it lists, how many of each one's newest unread items it draws, and what it says with none. */
  kinds: opt.texts(["place.channel", "place.chat"]),
  shows: opt.int(3),
  empty: opt.text("You're all caught up."),
});

export type UnreadsOptions = ReturnType<typeof unreadsOptions.decode>;
export const decodeUnreads = (o: Obj): UnreadsOptions => unreadsOptions.decode(o);

export const unreadsCommands = [
  { id: "unreads.markRead", label: "Mark channel read", category: "Chat", keys: ["Escape"], typing: true },
  { id: "unreads.markSpaceRead", label: "Mark server read", category: "Chat", keys: ["shift+Escape"], typing: true },
] as const;

/** What reads and moves read positions as the viewer. */
export interface ReadStateNeeds {
  /** What the viewer hasn't read in `scopes` and in held places of `kinds` (JSON lists of ids and kinds). */
  unreads: (scopes: string, kinds: string) => Promise<{ unreads: Readonly<Record<string, Unread>>; things: Thing[] }>;
  act: (action: Action) => Promise<Outcome>;
  /** The viewer's setting naming the thing their positions are kept in. */
  setting: { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
}

export interface ReadState {
  unreads: ReadStateNeeds["unreads"];
  /**
   * What was unread in `place` when it was opened: asked once per opening, before the position
   * there is first moved, so it says what the viewer hadn't read on arriving. `leave` ends the opening.
   */
  opened: (place: string) => Promise<Unread | null>;
  leave: (place: string) => void;
  /** Moves the viewer's position in `place` to `to`, making the thing positions are kept in first if they have none. */
  markRead: (place: string, to: Position) => Promise<Answered>;
  /** The viewer has seen `to`, the newest item in `place`: moves the position there unless it is there already. */
  reached: (place: string, to: Position) => void;
  /** Marks each of `places` read to its newest item (one op per place with something unread). */
  markAllRead: (places: readonly string[]) => Promise<Answered>;
}

export function createReadState(n: ReadStateNeeds): ReadState {
  let making: Promise<string | { ok: false; reason: string }> | null = null;
  const keptIn = (): Promise<string | { ok: false; reason: string }> => {
    const held = n.setting.get();
    if (typeof held === "string") return Promise.resolve(held);
    making ??= (async () => {
      const made = await n.act(make("reads"));
      if (!made.ok) return made;
      if (made.made === undefined) return { ok: false as const, reason: "The node made no place to keep what you've read." };
      const kept = await n.setting.set(made.made);
      return kept.ok ? made.made : kept;
    })().finally(() => {
      making = null;
    });
    return making;
  };
  const markRead = async (place: string, to: Position): Promise<Answered> => {
    const id = await keptIn();
    if (typeof id !== "string") return id;
    const out = await n.act({ do: "set", scope: id, prop: place, value: { item: to.item, at: to.at } });
    return out.ok ? { ok: true } : out;
  };
  const openings = new Map<string, Promise<Unread | null>>();
  const opened = (place: string): Promise<Unread | null> => {
    let o = openings.get(place);
    if (o === undefined) {
      o = n.unreads(JSON.stringify([place]), "[]").then((got) => got.unreads[place] ?? null, () => null);
      openings.set(place, o);
    }
    return o;
  };
  /** The position last written or being written per place, so seeing the same newest item again writes nothing. */
  const written = new Map<string, string>();
  const reached = (place: string, to: Position) => {
    if (written.get(place) === to.item) return;
    written.set(place, to.item);
    void opened(place).then(() => n.unreads(JSON.stringify([place]), "[]")).then(async (got) => {
      const u = got.unreads[place];
      if (u === undefined || u.read?.item === to.item || (u.read !== null && u.read.at > to.at)) return;
      const out = await markRead(place, to);
      if (!out.ok) written.delete(place);
    }, () => {
      written.delete(place);
    });
  };
  const markAllRead = async (places: readonly string[]): Promise<Answered> => {
    const got = await n.unreads(JSON.stringify(places), "[]");
    for (const [place, u] of Object.entries(got.unreads)) {
      if (u.newest === null || u.unread === 0) continue;
      const out = await markRead(place, u.newest);
      if (!out.ok) return out;
    }
    return { ok: true };
  };
  return { unreads: n.unreads, opened, leave: (place) => { openings.delete(place); }, markRead, reached, markAllRead };
}

export interface UnreadsNeeds {
  changes: (listener: () => void) => () => void;
  state: ReadState;
  shown: () => Thing | null;
  /** The places the space holds, which marking the space read marks. */
  places: () => readonly string[];
  /** Whether something is open over the space (a dialog, a popout, a reply being written), which Escape is for first. */
  busy: () => boolean;
  provide: Provide;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** When something came, as the bar says it: the time today, else the day and the time. */
export function since(at: number): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString([], { month: "long", day: "numeric" })} at ${time}`;
}

export function unreads(o: UnreadsOptions, n: UnreadsNeeds) {
  const [opened, setOpened] = createSignal<{ place: string; u: Unread } | null>(null);
  let openedPlace: string | null = null;
  createEffect(on(() => n.shown()?.id ?? null, (place) => {
    if (openedPlace !== null) n.state.leave(openedPlace);
    openedPlace = place;
    setOpened(null);
    if (place === null) return;
    void n.state.opened(place).then((u) => {
      if (u !== null && openedPlace === place) setOpened({ place, u });
    });
  }));
  onCleanup(() => {
    if (openedPlace !== null) n.state.leave(openedPlace);
  });
  const live = createRead(n.changes, n.state.unreads, () => {
    const place = n.shown()?.id;
    return place === undefined ? null : [JSON.stringify([place]), "[]"] as const;
  });
  const now = () => {
    const place = n.shown()?.id;
    return place === undefined ? undefined : readyValue(live())?.unreads[place];
  };
  const markShown = (): Promise<Answered> => {
    const place = n.shown()?.id;
    const newest = now()?.newest;
    return place === undefined || newest == null ? Promise.resolve({ ok: true }) : n.state.markRead(place, newest);
  };
  return {
    draw: () => <Bar o={o} n={n} opened={opened} now={now} mark={markShown} />,
    item: (item: Thing, depth: number) => (
      <Show when={o.line !== "" && depth === 0 && opened()?.u.first?.item === item.id}>
        <div class="unread-line" role="separator" aria-label={o.line}>
          <span class="unread-line-label">{o.line}</span>
        </div>
      </Show>
    ),
  };
}

function Bar(props: { o: UnreadsOptions; n: UnreadsNeeds; opened: () => { place: string; u: Unread } | null; now: () => Unread | undefined; mark: () => Promise<Answered> }) {
  const { o, n } = props;
  const marking = useFailure();
  useCommand(n.provide, "unreads.markRead", () => {
    void marking.attempt(props.mark());
    // The key is left to anything else bound to it.
    return false;
  }, () => o.keys && !n.busy());
  useCommand(n.provide, "unreads.markSpaceRead", () => {
    void marking.attempt(n.state.markAllRead(n.places()));
  }, () => o.keys && !n.busy() && n.places().length > 0);
  const shown = () => {
    if (o.bar === "") return null;
    const since = props.opened()?.u.since;
    const u = props.now();
    return since != null && u !== undefined && u.unread > 0 ? { count: u.more ? o.many.replace("{count}", String(u.unread)) : String(u.unread), since } : null;
  };
  return (
    <Show when={shown()}>
      {(s) => (
        <div class="unreads-bar" role="status">
          <span class="unreads-bar-text">{o.bar.replace("{count}", s().count).replace("{time}", since(s().since))}</span>
          <button type="button" class="unreads-bar-mark" onClick={() => { void marking.attempt(props.mark()); }}>
            {o.mark} {n.icon("check")}
          </button>
          <Failed reason={marking.failed()} />
        </div>
      )}
    </Show>
  );
}

export interface UnreadsListNeeds {
  changes: (listener: () => void) => () => void;
  state: ReadState;
  /** A place's items, newest last. */
  items: (place: string, depth: number) => Promise<Thing[]>;
  /** Where a place lies, in words ("#general · pond people"). */
  placeName: (place: Thing) => string;
  linkTo: (place: string) => string;
  drawItem: (item: Thing, depth: number) => JSX.Element;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** Every place with something unread, each with its newest unread items and the way to mark it read: an inbox's Unreads. */
export function unreadsList(o: UnreadsOptions, n: UnreadsListNeeds): () => JSX.Element {
  return () => <List o={o} n={n} />;
}

function List(props: { o: UnreadsOptions; n: UnreadsListNeeds }) {
  const { o, n } = props;
  const read = createRead(n.changes, n.state.unreads, () => ["[]", JSON.stringify(o.kinds)] as const);
  const places = createMemo(() => {
    const got = readyValue(read());
    if (got === null) return [];
    return got.things.filter((t) => t.held && (got.unreads[t.id]?.unread ?? 0) > 0).sort((a, b) => (got.unreads[b.id]?.newest?.at ?? 0) - (got.unreads[a.id]?.newest?.at ?? 0));
  });
  return (
    <Show when={read().state !== "loading"} fallback={<span class="loading" />}>
      <Show when={places().length > 0} fallback={<p class="empty unreads-empty">{o.empty}</p>}>
        <ol class="unreads-list">
          <For each={places()}>{(place) => <Place o={o} n={n} place={place} u={readyValue(read())?.unreads[place.id]} />}</For>
        </ol>
      </Show>
    </Show>
  );
}

function Place(props: { o: UnreadsOptions; n: UnreadsListNeeds; place: Thing; u: Unread | undefined }) {
  const { o, n } = props;
  const marking = useFailure();
  const items = createRead(n.changes, n.items, () => [props.place.id, 2] as const);
  const newest = () => {
    const first = props.u?.first;
    const all = readyValue(items()) ?? [];
    const from = first == null ? -1 : all.findIndex((t) => t.id === first.item);
    return (from < 0 ? all : all.slice(from)).filter((t) => t.held && t.kind === "message").slice(-o.shows);
  };
  return (
    <li class="unreads-place" data-kind={props.place.kind}>
      <header class="unreads-place-head">
        <a class="unreads-place-name" href={n.linkTo(props.place.id)}>{n.placeName(props.place) || titleOf(props.place)}</a>
        <button type="button" class="unreads-place-mark" onClick={() => { const to = props.u?.newest; if (to != null) void marking.attempt(n.state.markRead(props.place.id, to)); }}>
          {n.icon("check", o.mark)}
        </button>
      </header>
      <ol class="unreads-place-items">
        <For each={newest()}>{(t) => <li>{n.drawItem(t, 0)}</li>}</For>
      </ol>
      <Failed reason={marking.failed()} />
    </li>
  );
}
