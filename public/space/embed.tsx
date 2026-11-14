/** Things shown inside other things: a game, a list. Each renders from its typed shape only. */
import { useRef, useState } from "preact/hooks";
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

function Game(props: { n: EmbedNeeds; t: Thing }) {
  const playing = useFailure();
  const g = props.t.typed;
  if (g?.kind !== "game") return null;
  const side: Mark | null = g.x === props.n.me() ? "x" : g.o === props.n.me() ? "o" : null;
  const status = g.winner === "draw" ? "It's a draw." : g.winner !== null ? `${g.winner.toUpperCase()} wins.` : g.x === null || g.o === null ? "Waiting for players." : g.turn === side ? "Your turn." : `${(g.turn ?? "?").toUpperCase()} to play.`;
  return (
    <section class="embed" data-embed="game" aria-label={titleOf(props.t)}>
      <h4 class="embed-title">{titleOf(props.t)} · noughts and crosses</h4>
      <div class="board" role="group" aria-label="Board">
        {g.board.map((cell, i) => (
          <button key={i} type="button" class="cell" data-mark={cell ?? undefined} aria-label={`Cell ${String(i + 1)}`} disabled={cell !== null || g.winner !== null || side === null || g.turn !== side} onClick={() => void playing.attempt(props.n.act({ do: "verb", scope: props.t.id, verb: "move", args: { cell: i } }))}>
            {cell === "x" ? "✕" : cell === "o" ? "◯" : ""}
          </button>
        ))}
      </div>
      <p class="embed-status" role="status">{status}</p>
      <Failed reason={playing.failed} />
      {side === null && g.winner === null && (
        <div class="embed-actions">
          {g.x === null && <button onClick={() => void playing.attempt(props.n.act({ do: "verb", scope: props.t.id, verb: "join", args: { side: "x" } }))}>Play as ✕</button>}
          {g.o === null && <button onClick={() => void playing.attempt(props.n.act({ do: "verb", scope: props.t.id, verb: "join", args: { side: "o" } }))}>Play as ◯</button>}
        </div>
      )}
    </section>
  );
}

function List(props: { n: EmbedNeeds; t: Thing }) {
  const l = props.t.typed;
  const [title, setTitle] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const adding = useFailure();
  if (l?.kind !== "list") return null;
  return (
    <section class="embed" data-embed="list" aria-label={l.name}>
      <h4 class="embed-title">{l.name}</h4>
      <ol>
        {l.entries.map((e, i) => (
          <li key={i}>
            {e.title} {e.where !== "" && <span class="embed-where">{e.where}</span>}
          </li>
        ))}
      </ol>
      <form
        class="embed-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() === "") return;
          void sendDraft(inputDraft(input.current, setTitle), (sent) => adding.attempt(props.n.act({ do: "change", scope: props.t.id, prop: "doc", changes: [{ list: "items", push: { title: sent.trim(), where: "" } }] })));
        }}
      >
        <input ref={input} aria-label="Add a song" placeholder="Add a song" value={title} onInput={(e) => { setTitle(e.currentTarget.value); }} />
        <Failed reason={adding.failed} />
      </form>
    </section>
  );
}

export function Embed(props: { n: EmbedNeeds; t: Thing }) {
  if (!props.t.held) return <Closed what="thing" />;
  if (props.t.typed?.kind === "game") return <Game {...props} />;
  if (props.t.typed?.kind === "list") return <List {...props} />;
  return <p class="embed" data-embed="other">{titleOf(props.t)}</p>;
}
