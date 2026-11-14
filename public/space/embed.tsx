/** Things shown inside other things: a game, a list. Each renders from its typed shape only. */
import { createSignal, For, Index, Match, Show, Switch } from "solid-js";
import type { Mark } from "../../src/kinds.ts";
import type { Action, Outcome } from "../../src/actions.ts";
import { titleOf, type Thing } from "../things.ts";

/** What an embedded thing needs: acting as the viewer, and who that is. */
export interface EmbedNeeds {
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
}
import { Closed } from "../common.tsx";
import { inputDraft, sendDraft } from "./draft.ts";
import { Failed, useFailure } from "../failure.tsx";

type GameOf = Extract<NonNullable<Thing["typed"]>, { kind: "game" }>;
type ListOf = Extract<NonNullable<Thing["typed"]>, { kind: "list" }>;

function Game(props: { n: EmbedNeeds; t: Thing; g: GameOf }) {
  const playing = useFailure();
  const side = (): Mark | null => (props.g.x === props.n.me() ? "x" : props.g.o === props.n.me() ? "o" : null);
  const status = () => {
    const g = props.g;
    return g.winner === "draw" ? "It's a draw." : g.winner !== null ? `${g.winner.toUpperCase()} wins.` : g.x === null || g.o === null ? "Waiting for players." : g.turn === side() ? "Your turn." : `${(g.turn ?? "?").toUpperCase()} to play.`;
  };
  return (
    <div role="group" class="embed" data-embed="game" aria-label={titleOf(props.t)}>
      <p class="embed-title">{titleOf(props.t)} · noughts and crosses</p>
      <div class="board" role="group" aria-label="Board">
        <Index each={props.g.board}>
          {(cell, i) => (
            <button type="button" class="cell" data-mark={cell() ?? undefined} aria-label={`Cell ${String(i + 1)}`} disabled={cell() !== null || props.g.winner !== null || side() === null || props.g.turn !== side()} onClick={() => void playing.attempt(props.n.act({ do: "verb", scope: props.t.id, verb: "move", args: { cell: i } }))}>
              {cell() === "x" ? "✕" : cell() === "o" ? "◯" : ""}
            </button>
          )}
        </Index>
      </div>
      <p class="embed-status" role="status">{status()}</p>
      <Failed reason={playing.failed()} />
      <Show when={side() === null && props.g.winner === null}>
        <div class="embed-actions">
          <Show when={props.g.x === null}>
            <button onClick={() => void playing.attempt(props.n.act({ do: "verb", scope: props.t.id, verb: "join", args: { side: "x" } }))}>Play as ✕</button>
          </Show>
          <Show when={props.g.o === null}>
            <button onClick={() => void playing.attempt(props.n.act({ do: "verb", scope: props.t.id, verb: "join", args: { side: "o" } }))}>Play as ◯</button>
          </Show>
        </div>
      </Show>
    </div>
  );
}

function List(props: { n: EmbedNeeds; t: Thing; l: ListOf }) {
  const [title, setTitle] = createSignal("");
  let input: HTMLInputElement | undefined;
  const adding = useFailure();
  return (
    <div role="group" class="embed" data-embed="list" aria-label={props.l.name}>
      <p class="embed-title">{props.l.name}</p>
      <ol>
        <For each={props.l.entries}>
          {(e) => (
            <li>
              {e.title}{" "}
              <Show when={e.where !== ""}>
                <span class="embed-where">{e.where}</span>
              </Show>
            </li>
          )}
        </For>
      </ol>
      <form
        class="embed-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (title().trim() === "") return;
          void sendDraft(inputDraft(input ?? null, setTitle), (sent) => adding.attempt(props.n.act({ do: "change", scope: props.t.id, prop: "doc", changes: [{ list: "items", push: { title: sent.trim(), where: "" } }] })));
        }}
      >
        <input ref={input} aria-label="Add a song" placeholder="Add a song" value={title()} onInput={(e) => { setTitle(e.currentTarget.value); }} />
        <Failed reason={adding.failed()} />
      </form>
    </div>
  );
}

export function Embed(props: { n: EmbedNeeds; t: Thing }) {
  const game = () => (props.t.typed?.kind === "game" ? props.t.typed : null);
  const list = () => (props.t.typed?.kind === "list" ? props.t.typed : null);
  return (
    <Switch
      fallback={
        <p class="embed" data-embed="other">
          {titleOf(props.t)}
        </p>
      }
    >
      <Match when={!props.t.held}>
        <Closed what="thing" />
      </Match>
      <Match when={game()}>{(g) => <Game n={props.n} t={props.t} g={g()} />}</Match>
      <Match when={list()}>{(l) => <List n={props.n} t={props.t} l={l()} />}</Match>
    </Switch>
  );
}
