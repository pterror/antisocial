/** A page's ordered blocks, edited in place. */
import { useEffect, useRef, useState } from "preact/hooks";
import { make } from "../../../src/inputs.ts";
import { act, splice, textOf, titleOf, type Session, type Thing } from "../../api.ts";
import { Editor } from "../../text/editor.tsx";
import { go } from "../../urls.ts";

export interface BlocksNeeds {
  s: Session;
  space: () => Thing;
  shown: () => Thing | null;
  linkTo: (sub: string) => string;
}

export function blocks(_o: unknown, n: BlocksNeeds) {
  return { space: [{ region: "items" as const, draw: () => <Blocks n={n} /> }] };
}

const isPage = (t: Thing) => t.typed?.kind === "page";
const isDatabase = (t: Thing) => t.typed?.kind === "place" && t.typed.place === "database";

/** A block's text, edited in place; saved as one splice when it loses focus. */
function Block(props: { s: Session; t: Thing; onEnter: () => void; focus: boolean }) {
  const saved = textOf(props.t);
  const [text, setText] = useState(saved);
  const latest = useRef(text);
  latest.current = text;
  useEffect(() => {
    setText(saved);
  }, [saved]);
  const save = () => {
    const change = splice(saved, latest.current);
    if (change !== null) void act(props.s, { do: "edit", scope: props.t.id, prop: "text", ...change });
  };
  return (
    <li class="block" data-id={props.t.id}>
      <Editor
        name="block"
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
    </li>
  );
}

function Blocks(props: { n: BlocksNeeds }) {
  const { n } = props;
  const p = n.shown();
  const [focus, setFocus] = useState<string | null>(null);
  if (p === null || isDatabase(p)) return null;
  const list = (p.contains ?? []).filter((c) => c.typed?.kind === "block");
  const addAfter = async (index: number) => {
    const made = await act(n.s, make("block", { in: p.id, props: { text: "" }, readers: [`read@${p.id}`] }));
    if (!made.ok || made.made === undefined) return;
    const ids = list.map((b) => b.id);
    ids.splice(index + 1, 0, made.made);
    await act(n.s, { do: "set", scope: p.id, prop: "order", value: ids });
    setFocus(made.made);
  };
  return (
    <article class="page">
      <input class="page-title" aria-label="Title" value={titleOf(p)} onChange={(e) => void act(n.s, { do: "set", scope: p.id, prop: isPage(p) ? "title" : "name", value: e.currentTarget.value })} />
      {p.typed?.kind === "page" && p.typed.day !== null && <p class="page-day">Daily note</p>}
      <ul class="blocks">
        {list.map((b, i) => (
          <Block key={b.id} s={n.s} t={b} focus={focus === b.id} onEnter={() => void addAfter(i)} />
        ))}
      </ul>
      <menu class="page-actions">
        <li>
          <button type="button" onClick={() => void addAfter(list.length - 1)}>
            Add a block
          </button>
        </li>
        <li>
          <button type="button" onClick={() => void act(n.s, make("page", { in: p.id, props: { title: "Untitled" }, readers: [`read@${p.id}`] }))}>
            Sub-page
          </button>
        </li>
        <li>
          <button type="button" onClick={() => void act(n.s, { do: "copy", scope: p.id, in: n.space().id }).then((o) => { if (o.ok && o.made !== undefined) go(n.linkTo(o.made)); })}>
            Duplicate as new page
          </button>
        </li>
      </menu>
    </article>
  );
}
