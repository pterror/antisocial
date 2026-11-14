/**
 * Post flair: a label a post's author picks from its place's list, shown as a pill on the post.
 * Placed inside items it is the pill (and, for the post's author, the choice); placed in the layout,
 * the place's list of labels to edit, for whoever may set the place's props. Who may edit the list
 * is the core's call: anyone who may write the place, until rights per prop (FEATURES AG-2) let a
 * moderator alone.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { createMenu } from "../../menu.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { Modal } from "../surface.tsx";
import { opt, options, type Obj } from "../options.ts";

export const postFlairOptions = options({
  label: opt.text("Flair"),
  title: opt.text("Post flair"),
});

export type PostFlairOptions = ReturnType<typeof postFlairOptions.decode>;
export const decodePostFlair = (o: Obj): PostFlairOptions => postFlairOptions.decode(o);

export interface PostFlairNeeds {
  me: () => string;
  /** The place whose list of labels applies. */
  space: () => Thing;
  act: (action: Action) => Promise<Outcome>;
  isOpen: () => boolean;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

const flairsOf = (t: Thing): readonly string[] => (t.typed?.kind === "place" ? (t.typed.flairs ?? []) : []);
const flairOf = (t: Thing): string => (t.typed?.kind === "message" ? (t.typed.flair ?? "") : "");

export function postFlair(o: PostFlairOptions, n: PostFlairNeeds) {
  return {
    item: (item: Thing, depth: number) => (depth > 0 ? null : <Pill o={o} n={n} item={item} />),
    draw: () => (
      <Show when={n.isOpen()}>
        <Settings o={o} n={n} />
      </Show>
    ),
  };
}

function Pill(props: { o: PostFlairOptions; n: PostFlairNeeds; item: Thing }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const choosing = useFailure(`flair:${props.item.id}`);
  const mine = () => props.item.owner?.id === n.me();
  const choose = (v: string) => {
    menu.set(false);
    void choosing.attempt(n.act({ do: "set", scope: props.item.id, prop: "flair", value: v }));
  };
  return (
    <span class="post-flair">
      <Show when={flairOf(props.item) !== ""}>
        <span class="post-flair-pill">{flairOf(props.item)}</span>
      </Show>
      <Show when={mine() && flairsOf(n.space()).length > 0}>
        <button ref={menu.button} type="button" class="post-flair-open" aria-haspopup="menu" aria-expanded={menu.open()} onClick={() => { menu.toggle(); }}>
          {flairOf(props.item) === "" ? `Add ${o.label.toLowerCase()}` : n.icon("edit", `Change ${o.label.toLowerCase()}`)}
        </button>
        <div ref={menu.panel} class="post-flair-menu" popover="manual" role="menu" aria-label={o.title}>
          <Show when={menu.open()}>
            <For each={flairsOf(n.space())}>
              {(f) => (
                <button type="button" role="menuitemradio" aria-checked={flairOf(props.item) === f} onClick={() => { choose(f); }}>
                  {f}
                </button>
              )}
            </For>
            <button type="button" role="menuitemradio" aria-checked={flairOf(props.item) === ""} onClick={() => { choose(""); }}>
              None
            </button>
          </Show>
        </div>
      </Show>
      <Failed reason={choosing.failed()} />
    </span>
  );
}

function Settings(props: { o: PostFlairOptions; n: PostFlairNeeds }) {
  const { o, n } = props;
  const [adding, setAdding] = createSignal("");
  const saving = useFailure();
  const save = (list: readonly string[]) => saving.attempt(n.act({ do: "set", scope: n.space().id, prop: "flairs", value: [...list] }));
  return (
    <Modal label={o.title} class="post-flair-settings" onClose={n.close}>
      <div class="post-flair-body">
        <h2>{o.title}</h2>
        <p class="settings-note">Labels people can put on their posts here.</p>
        <ul class="post-flair-list">
          <For each={flairsOf(n.space())}>
            {(f) => (
              <li class="post-flair-row">
                <span class="post-flair-pill">{f}</span>
                <button type="button" onClick={() => { void save(flairsOf(n.space()).filter((x) => x !== f)); }}>
                  Remove
                </button>
              </li>
            )}
          </For>
        </ul>
        <form class="post-flair-add" onSubmit={(e) => {
          e.preventDefault();
          const v = adding().trim();
          if (v === "" || flairsOf(n.space()).includes(v)) return;
          void save([...flairsOf(n.space()), v]).then((r) => { if (r.ok) setAdding(""); });
        }}>
          <input value={adding()} maxLength={64} placeholder="New flair" aria-label="New flair" onInput={(e) => setAdding(e.currentTarget.value)} />
          <button type="submit" class="primary">
            Add
          </button>
        </form>
        <Failed reason={saving.failed()} />
        <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
      </div>
    </Modal>
  );
}
