/**
 * Things shown inside an item: a game, a list, another space. Each is where it is, by its own rules:
 * showing it in a post lets nobody see it who couldn't, or do more with it than they may.
 */
import { createSignal, For, Index, Match, Show, Switch } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Closed } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { inputDraft, sendDraft } from "../../public/space/draft.ts";
import { opt, options } from "../../public/space/options.ts";
import { called, words } from "../item.ts";

export const embedsOptions = options({
  /** The field that puts something on a list. */
  add: opt.text("Add a song"),
});

export type EmbedsOptions = ReturnType<typeof embedsOptions.decode>;

export type Side = "x" | "o";

export interface Game {
  /** Who plays each side, once somebody does. */
  x: Key | null;
  o: Key | null;
  winner: Side | "nobody" | null;
  /** The cells taken, 0 to 8, in the order they were: x begins. */
  moves: readonly number[];
}

export interface EmbedsNeeds {
  /** What an item has shown inside it, of what the viewer may see. */
  inside: (row: Row) => readonly Key[];
  /** One of them; null while it isn't known, and undefined where the viewer may not see it any more. */
  thing: (id: Key) => () => Row | null | undefined;
  /** Whether the viewer may take part in it. */
  mayPlay: (id: Key) => () => boolean;
  mayAdd: (id: Key) => () => boolean;
  /** The noughts and crosses a thing is, if it's that. */
  game: (row: Row) => () => Game | null;
  sit: (game: Key, side: Side) => Promise<Answered>;
  play: (game: Key, cell: number) => Promise<Answered>;
  /** What's on a list, the oldest first. */
  entries: (list: Key) => () => readonly Row[];
  add: (list: Key, title: string) => Promise<Answered>;
  /** Where something else is shown, once that's known; null where no site shows it. */
  address: (id: Key) => () => string | null;
  me: Key;
}

export function embeds(o: EmbedsOptions, n: EmbedsNeeds) {
  return {
    item: (row: Row) => (
      <Show when={n.inside(row).length > 0}>
        <div class="embeds">
          <For each={n.inside(row)}>{(id) => <Embed o={o} n={n} id={id} />}</For>
        </div>
      </Show>
    ),
  };
}

function Embed(props: { o: EmbedsOptions; n: EmbedsNeeds; id: Key }) {
  const { o, n } = props;
  const thing = n.thing(props.id);
  return (
    <Switch>
      <Match when={thing() === undefined}>
        <Closed what="thing" />
      </Match>
      <Match when={thing()}>
        {(t) => {
          const game = n.game(t());
          return (
            <Switch fallback={<Other n={n} t={t()} />}>
              <Match when={game()}>{(g) => <Board n={n} t={t()} g={g()} />}</Match>
              <Match when={t().item?.is?.list}>
                <List o={o} n={n} t={t()} />
              </Match>
            </Switch>
          );
        }}
      </Match>
    </Switch>
  );
}

const CELLS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;
const SIDES: readonly { side: Side; sign: string }[] = [{ side: "x", sign: "✕" }, { side: "o", sign: "◯" }];
const GAME = "noughts and crosses";

function Board(props: { n: EmbedsNeeds; t: Row; g: Game }) {
  const { n } = props;
  const playing = useFailure();
  const may = n.mayPlay(props.t.thing);
  const mine = (side: Side) => props.g[side] === n.me;
  const seated = () => mine("x") || mine("o");
  const turn = (): Side => (props.g.moves.length % 2 === 0 ? "x" : "o");
  const on = (cell: number): Side | null => { const at = props.g.moves.indexOf(cell); return at < 0 ? null : at % 2 === 0 ? "x" : "o"; };
  const status = () => {
    const { winner, x, o } = props.g;
    return winner === "nobody" ? "It's a draw." : winner !== null ? `${winner.toUpperCase()} wins.` : x === null || o === null ? "Waiting for players." : mine(turn()) ? "Your turn." : `${turn().toUpperCase()} to play.`;
  };
  const title = () => called(props.t.item);
  return (
    <div role="group" class="embed" data-embed="game" aria-label={title() || GAME}>
      <p class="embed-title">{title() === "" ? "" : `${title()} · `}{GAME}</p>
      <div class="board" role="group" aria-label="Board">
        <Index each={CELLS}>
          {(cell) => (
            <button type="button" class="cell" data-mark={on(cell()) ?? undefined} aria-label={`Cell ${String(cell() + 1)}`} disabled={on(cell()) !== null || props.g.winner !== null || props.g.x === null || props.g.o === null || !mine(turn())} onClick={() => void playing.attempt(n.play(props.t.thing, cell()))}>
              {SIDES.find((s) => s.side === on(cell()))?.sign ?? ""}
            </button>
          )}
        </Index>
      </div>
      <p class="embed-status" role="status">{status()}</p>
      <Failed reason={playing.failed()} />
      <Show when={!seated() && props.g.winner === null && may()}>
        <div class="embed-actions">
          <For each={SIDES.filter((s) => props.g[s.side] === null)}>{(s) => <button type="button" onClick={() => void playing.attempt(n.sit(props.t.thing, s.side))}>Play as {s.sign}</button>}</For>
        </div>
      </Show>
    </div>
  );
}

function List(props: { o: EmbedsOptions; n: EmbedsNeeds; t: Row }) {
  const { o, n } = props;
  const [title, setTitle] = createSignal("");
  let input: HTMLInputElement | undefined;
  const adding = useFailure();
  const entries = n.entries(props.t.thing);
  const may = n.mayAdd(props.t.thing);
  return (
    <div role="group" class="embed" data-embed="list" aria-label={called(props.t.item)}>
      <p class="embed-title">{called(props.t.item)}</p>
      <ol>
        <For each={entries()}>
          {(e) => (
            <li>
              {called(e.item) || words(e.item)}{" "}
              <Show when={called(e.item) === "" ? "" : words(e.item)}>{(more) => <span class="embed-where">{more()}</span>}</Show>
            </li>
          )}
        </For>
      </ol>
      <Show when={may()}>
        <form
          class="embed-add"
          onSubmit={(e) => {
            e.preventDefault();
            if (title().trim() === "") return;
            void sendDraft(inputDraft(input ?? null, setTitle), (sent) => adding.attempt(n.add(props.t.thing, sent.trim())));
          }}
        >
          <input ref={input} aria-label={o.add} placeholder={o.add} value={title()} onInput={(e) => { setTitle(e.currentTarget.value); }} />
          <Failed reason={adding.failed()} />
        </form>
      </Show>
    </div>
  );
}

function Other(props: { n: EmbedsNeeds; t: Row }) {
  const address = props.n.address(props.t.thing);
  const name = () => called(props.t.item) || words(props.t.item) || "Something";
  return (
    <p class="embed" data-embed="other">
      <Show when={address()} fallback={name()}>{(to) => <a href={to()}>{name()}</a>}</Show>
    </p>
  );
}
