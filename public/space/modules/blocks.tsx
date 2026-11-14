/** A page's ordered blocks, edited in place. */
import { useEffect, useRef, useState } from "preact/hooks";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { splice, textOf, titleOf, type Thing } from "../../things.ts";
import { Editor, type EditorCommands } from "../../text/editor.tsx";
import { Failed, useFailure } from "../../failure.tsx";

export interface BlocksNeeds {
  act: (action: Action) => Promise<Outcome>;
  editor: EditorCommands;
  go: (url: string) => void;
  space: () => Thing;
  shown: () => Thing | null;
  linkTo: (sub: string) => string;
}

export function blocks(_o: unknown, n: BlocksNeeds) {
  return { draw: () => <Blocks n={n} /> };
}

const isPage = (t: Thing) => t.typed?.kind === "page";
const isDatabase = (t: Thing) => t.typed?.kind === "place" && t.typed.place === "database";

/** A block's text, edited in place; saved as one splice when it loses focus. Text that couldn't be saved stays in the field beside why, and goes with the next save. */
function Block(props: { n: BlocksNeeds; t: Thing; onEnter: () => void; focus: boolean }) {
  const saved = textOf(props.t);
  const [text, setText] = useState(saved);
  const latest = useRef(text);
  latest.current = text;
  const saving = useFailure();
  useEffect(() => {
    setText(saved);
  }, [saved]);
  const save = () => {
    const change = splice(saved, latest.current);
    if (change !== null) void saving.attempt(props.n.act({ do: "edit", scope: props.t.id, prop: "text", ...change }));
  };
  return (
    <li class="block" data-id={props.t.id}>
      <Editor
        name="block"
        commands={props.n.editor}
        label="Block"
        placeholder="Type, or press Enter for a new block"
        value={text}
        onChange={(v) => {
          latest.current = v;
          setText(v);
        }}
        onBlur={save}
        enter="submit"
        onSubmit={() => {
          save();
          props.onEnter();
        }}
        autofocus={props.focus}
      />
      <Failed reason={saving.failed} />
    </li>
  );
}

function Blocks(props: { n: BlocksNeeds }) {
  const { n } = props;
  const p = n.shown();
  const [focus, setFocus] = useState<string | null>(null);
  const changing = useFailure();
  if (p === null || isDatabase(p)) return null;
  const list = (p.contains ?? []).filter((c) => c.typed?.kind === "block");
  const addAfter = async (index: number) => {
    const made = await changing.attempt(n.act(make("block", { in: p.id, props: { text: "" }, readers: [`read@${p.id}`] })));
    if (!made.ok || made.made === undefined) return;
    const ids = list.map((b) => b.id);
    ids.splice(index + 1, 0, made.made);
    if ((await changing.attempt(n.act({ do: "set", scope: p.id, prop: "order", value: ids }))).ok) setFocus(made.made);
  };
  return (
    <article class="page">
      <input class="page-title" aria-label="Title" value={titleOf(p)} onChange={(e) => void changing.attempt(n.act({ do: "set", scope: p.id, prop: isPage(p) ? "title" : "name", value: e.currentTarget.value }))} />
      {p.typed?.kind === "page" && p.typed.day !== null && <p class="page-day">Daily note</p>}
      <ul class="blocks">
        {list.map((b, i) => (
          <Block key={b.id} n={n} t={b} focus={focus === b.id} onEnter={() => void addAfter(i)} />
        ))}
      </ul>
      <menu class="page-actions">
        <li>
          <button type="button" onClick={() => void addAfter(list.length - 1)}>
            Add a block
          </button>
        </li>
        <li>
          <button type="button" onClick={() => void changing.attempt(n.act(make("page", { in: p.id, props: { title: "Untitled" }, readers: [`read@${p.id}`] })))}>
            Sub-page
          </button>
        </li>
        <li>
          <button type="button" onClick={() => void changing.attempt(n.act({ do: "copy", scope: p.id, in: n.space().id })).then((o) => { if (o.ok && o.made !== undefined) n.go(n.linkTo(o.made)); })}>
            Duplicate as new page
          </button>
        </li>
      </menu>
      <Failed reason={changing.failed} />
    </article>
  );
}
