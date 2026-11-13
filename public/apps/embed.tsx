/** Things shown inside other things: a game, a list. Each renders from its typed shape only. */
import { useState } from "preact/hooks";
import type { Mark } from "../../src/kinds.ts";
import { act, titleOf, type Session, type Thing } from "../api.ts";
import { Closed } from "../common.tsx";

function Game(props: { s: Session; t: Thing }) {
  const g = props.t.typed;
  if (g?.kind !== "game") return null;
  const side: Mark | null = g.x === props.s.as ? "x" : g.o === props.s.as ? "o" : null;
  const status = g.winner === "draw" ? "It's a draw." : g.winner !== null ? `${g.winner.toUpperCase()} wins.` : g.x === null || g.o === null ? "Waiting for players." : g.turn === side ? "Your turn." : `${(g.turn ?? "?").toUpperCase()} to play.`;
  return (
    <div class="embed game">
      <div class="embed-title">{titleOf(props.t)} · noughts and crosses</div>
      <div class="board">
        {g.board.map((cell, i) => (
          <button key={i} class={`cell ${cell ?? ""}`} disabled={cell !== null || g.winner !== null || side === null || g.turn !== side} onClick={() => void act(props.s, { do: "verb", scope: props.t.id, verb: "move", args: { cell: i } })}>
            {cell === "x" ? "✕" : cell === "o" ? "◯" : ""}
          </button>
        ))}
      </div>
      <div class="muted small">{status}</div>
      {side === null && g.winner === null && (
        <div class="row">
          {g.x === null && <button onClick={() => void act(props.s, { do: "verb", scope: props.t.id, verb: "join", args: { side: "x" } })}>Play as ✕</button>}
          {g.o === null && <button onClick={() => void act(props.s, { do: "verb", scope: props.t.id, verb: "join", args: { side: "o" } })}>Play as ◯</button>}
        </div>
      )}
    </div>
  );
}

function List(props: { s: Session; t: Thing }) {
  const l = props.t.typed;
  const [title, setTitle] = useState("");
  if (l?.kind !== "list") return null;
  return (
    <div class="embed list">
      <div class="embed-title">♫ {l.name}</div>
      <ol>
        {l.entries.map((e, i) => (
          <li key={i}>
            {e.title} {e.where !== "" && <span class="muted small">{e.where}</span>}
          </li>
        ))}
      </ol>
      <form
        class="row"
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim() === "") return;
          void act(props.s, { do: "change", scope: props.t.id, prop: "doc", changes: [{ list: "items", push: { title: title.trim(), where: "" } }] }).then((o) => {
            if (o.ok) setTitle("");
          });
        }}
      >
        <input placeholder="Add a song" value={title} onInput={(e) => { setTitle(e.currentTarget.value); }} />
      </form>
    </div>
  );
}

export function Embed(props: { s: Session; t: Thing }) {
  if (!props.t.held) return <Closed what="thing" />;
  if (props.t.typed?.kind === "game") return <Game {...props} />;
  if (props.t.typed?.kind === "list") return <List {...props} />;
  return <div class="embed muted small">{titleOf(props.t)}</div>;
}
