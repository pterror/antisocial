/**
 * Post flair: a label a post's author picks from its place's list, shown as a pill on the post.
 * Placed inside items it is the pill (and, for the post's author, the choice); placed in the layout,
 * the place's list of labels to edit, for whoever may set the place's props. Who may edit the list
 * is the core's call: anyone who may write the place, until rights per prop (FEATURES AG-2) let a
 * moderator alone. A label may have colours (a background and light or dark text, as Reddit's);
 * a post keeps the colours its label had when it was chosen.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import { flairJson, type FlairColours } from "../../../src/kinds.ts";
import type { Thing } from "../../things.ts";
import { createMenu } from "../../menu.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { Modal } from "../surface.tsx";
import { opt, options, type Obj } from "../options.ts";

export const postFlairOptions = options({
  label: opt.text("Flair"),
  title: opt.text("Post flair"),
  /** The backgrounds offered for a label, as `#rrggbb`. */
  colours: opt.texts(["#d9480f", "#c2255c", "#9c36b5", "#6741d9", "#1971c2", "#0c8599", "#099268", "#2f9e44", "#e8a200", "#495057", "#dee2e6", "#ffe066"]),
  /** The text colours offered on a background: light, then dark. */
  light: opt.text("#ffffff"),
  dark: opt.text("#1a1a1a"),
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
const coloursIn = (t: Thing, flair: string): FlairColours | null => (t.typed?.kind === "place" ? (t.typed.flairColours?.[flair] ?? null) : null);
const flairOf = (t: Thing): string => (t.typed?.kind === "message" ? (t.typed.flair ?? "") : "");
const coloursOf = (t: Thing): FlairColours | null => (t.typed?.kind === "message" ? (t.typed.flairColours ?? null) : null);

/** A flair drawn as a pill, in its colours where it has any. */
export function Pill(props: { text: string; colours: FlairColours | null; class?: string }) {
  return (
    <span class={props.class ?? "post-flair-pill"} data-coloured={props.colours === null ? undefined : ""} style={props.colours === null ? undefined : { "--flair-bg": props.colours.background, "--flair-ink": props.colours.color }}>
      {props.text}
    </span>
  );
}

export function postFlair(o: PostFlairOptions, n: PostFlairNeeds) {
  return {
    item: (item: Thing, depth: number) => (depth > 0 ? null : <Chosen o={o} n={n} item={item} />),
    draw: () => (
      <Show when={n.isOpen()}>
        <Settings o={o} n={n} />
      </Show>
    ),
  };
}

function Chosen(props: { o: PostFlairOptions; n: PostFlairNeeds; item: Thing }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const choosing = useFailure(`flair:${props.item.id}`);
  const mine = () => props.item.owner?.id === n.me();
  const choose = (v: string) => {
    menu.set(false);
    void choosing.attempt(n.act({ do: "set", scope: props.item.id, prop: "flair", value: v === "" ? "" : flairJson(v, coloursIn(n.space(), v)) }));
  };
  return (
    <span class="post-flair">
      <Show when={flairOf(props.item) !== ""}>
        <Pill text={flairOf(props.item)} colours={coloursOf(props.item)} />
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
                  <Pill text={f} colours={coloursIn(n.space(), f)} />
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
  const listed = () => flairsOf(n.space()).map((text) => ({ text, colours: coloursIn(n.space(), text) }));
  const save = (list: readonly { text: string; colours: FlairColours | null }[]) => saving.attempt(n.act({ do: "set", scope: n.space().id, prop: "flairs", value: list.map((f) => flairJson(f.text, f.colours)) }));
  const recolour = (text: string, colours: FlairColours | null) => void save(listed().map((f) => (f.text === text ? { text, colours } : f)));
  return (
    <Modal label={o.title} class="post-flair-settings" onClose={n.close}>
      <div class="post-flair-body">
        <h2>{o.title}</h2>
        <p class="settings-note">Labels people can put on their posts here, each in its own colours.</p>
        <ul class="post-flair-list">
          <For each={listed()}>
            {(f) => (
              <li class="post-flair-row" data-flair={f.text}>
                <Pill text={f.text} colours={f.colours} />
                <span class="post-flair-colours" role="radiogroup" aria-label={`Background of ${f.text}`}>
                  <button type="button" role="radio" class="post-flair-swatch" data-none="" aria-checked={f.colours === null} aria-label="No colour" onClick={() => { recolour(f.text, null); }} />
                  <For each={o.colours}>
                    {(c) => (
                      <button type="button" role="radio" class="post-flair-swatch" style={{ "--swatch": c }} aria-checked={f.colours?.background === c} aria-label={c} onClick={() => { recolour(f.text, { background: c, color: f.colours?.color ?? o.light }); }} />
                    )}
                  </For>
                </span>
                <Show when={f.colours}>
                  {(c) => (
                    <span class="post-flair-ink" role="radiogroup" aria-label={`Text of ${f.text}`}>
                      <button type="button" role="radio" aria-checked={c().color === o.light} onClick={() => { recolour(f.text, { background: c().background, color: o.light }); }}>
                        Light text
                      </button>
                      <button type="button" role="radio" aria-checked={c().color === o.dark} onClick={() => { recolour(f.text, { background: c().background, color: o.dark }); }}>
                        Dark text
                      </button>
                    </span>
                  )}
                </Show>
                <button type="button" class="post-flair-remove" onClick={() => { void save(listed().filter((x) => x.text !== f.text)); }}>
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
          void save([...listed(), { text: v, colours: null }]).then((r) => { if (r.ok) setAdding(""); });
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
