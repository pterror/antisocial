/** A page's ordered blocks, edited in place. */
import { createEffect, createSignal, For, on, Show } from "solid-js";
import { make } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { splice, textOf, titleOf, type Thing } from "../../things.ts";
import { Editor, type EditorCommands } from "../../text/editor.tsx";
import { Failed, saveField, useFailure } from "../../failure.tsx";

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
  const saved = () => textOf(props.t);
  const [text, setText] = createSignal(saved());
  const saving = useFailure();
  // What the node holds once what was sent lands: a second save before the first's answer is a splice from what the first sent, not from the text held before it.
  let base = saved();
  createEffect(on(saved, (s) => { base = s; setText(s); }, { defer: true }));
  const save = () => {
    const change = splice(base, text());
    if (change === null) return;
    base = text();
    void saving.attempt(props.n.act({ do: "edit", scope: props.t.id, prop: "text", ...change })).then((o) => {
      if (!o.ok) base = saved();
    });
  };
  return (
    <li class="block" data-id={props.t.id}>
      <Editor
        name="block"
        commands={props.n.editor}
        label="Block"
        placeholder="Type, or press Enter for a new block"
        value={text()}
        onChange={setText}
        onBlur={save}
        enter="submit"
        onSubmit={() => {
          save();
          props.onEnter();
        }}
        focusKey={props.focus ? 1 : 0}
      />
      <Failed reason={saving.failed()} />
    </li>
  );
}

function Blocks(props: { n: BlocksNeeds }) {
  const { n } = props;
  const page = () => {
    const p = n.shown();
    return p === null || isDatabase(p) ? null : p;
  };
  return (
    <Show when={page()} keyed>
      {(p) => <Page n={n} p={p} />}
    </Show>
  );
}

function Page(props: { n: BlocksNeeds; p: Thing }) {
  const { n, p } = props;
  const [focus, setFocus] = createSignal<string | null>(null);
  const changing = useFailure();
  const list = () => (p.contains ?? []).filter((c) => c.typed?.kind === "block");
  const addAfter = async (index: number) => {
    const made = await changing.attempt(n.act(make("block", { in: p.id, props: { text: "" }, readers: [`read@${p.id}`] })));
    if (!made.ok || made.made === undefined) return;
    setFocus(made.made);
    const ids = list().map((b) => b.id);
    ids.splice(index + 1, 0, made.made);
    await changing.attempt(n.act({ do: "set", scope: p.id, prop: "order", value: ids }));
  };
  return (
    <article class="page">
      <input class="page-title" aria-label="Title" value={titleOf(p)} onChange={(e) => { const value = e.currentTarget.value; void saveField(changing.attempt, () => n.act({ do: "set", scope: p.id, prop: isPage(p) ? "title" : "name", value }), e.currentTarget, () => titleOf(p)); }} />
      <Show when={p.typed?.kind === "page" && p.typed.day !== null}>
        <p class="page-day">Daily note</p>
      </Show>
      <ul class="blocks">
        <For each={list()}>{(b, i) => <Block n={n} t={b} focus={focus() === b.id} onEnter={() => void addAfter(i())} />}</For>
      </ul>
      <menu class="page-actions">
        <li>
          <button type="button" onClick={() => void addAfter(list().length - 1)}>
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
      <Failed reason={changing.failed()} />
    </article>
  );
}
