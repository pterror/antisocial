/**
 * The labels an item has, as pills, and for whoever may change them the choice from those its place
 * offers: a forum's tags, with emoji. The place's list is edited on a page of the space's settings,
 * with each label's colors where the options offer some.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";
import { opt, options } from "../../public/space/options.ts";
import { Chooser, labelsOn, Pill, type Label } from "../parts/labels.tsx";

export const labelsOptions = options({
  /** Whose list applies: the space's, or that of the place shown in it (a forum channel in a server). */
  in: opt.choice(["space", "shown"] as const, "space"),
  /** How many one item may have, where the place doesn't say. */
  max: opt.int(1),
  /** Whether an item's author can choose its labels where they're shown. */
  choose: opt.bool(true),
  label: opt.text("Flair"),
  /** What the list is called, in the space's settings too; `editable` puts it there. */
  title: opt.text("Post flair"),
  editable: opt.bool(false),
  /** The backgrounds offered for a label in the list's editor, as `#rrggbb`; none: labels have no colors here. */
  colors: opt.texts([]),
  /** The text colors offered on a background: light, then dark. */
  light: opt.text("#ffffff"),
  dark: opt.text("#1a1a1a"),
});

export type LabelsOptions = ReturnType<typeof labelsOptions.decode>;

export interface LabelsNeeds {
  me: Key;
  /** The labels the place offers, in its order. */
  offered: () => readonly Label[];
  /** Gives an item these labels and no others. */
  put: (item: Key, labels: readonly Key[]) => Promise<Answered>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function labels(o: LabelsOptions, n: LabelsNeeds) {
  return { item: (row: Row, depth: number) => (depth > 0 ? null : <Pills o={o} n={n} row={row} />) };
}

function Pills(props: { o: LabelsOptions; n: LabelsNeeds; row: Row }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const choosing = useFailure();
  const has = () => labelsOn(props.row);
  const shown = () => n.offered().filter((l) => has().includes(l.label));
  const mine = () => o.choose && props.row.item?.author === n.me && n.offered().length > 0;
  const max = () => n.offered()[0]?.most ?? o.max;
  const choose = (v: readonly Key[]) => {
    if (max() <= 1) menu.set(false);
    void choosing.attempt(n.put(props.row.thing, v));
  };
  return (
    <Show when={shown().length > 0 || mine()}>
      <span class="labels">
        <For each={shown()}>{(l) => <Pill label={l} />}</For>
        <Show when={mine()}>
          <button ref={menu.button} type="button" class="labels-open" aria-haspopup="dialog" aria-expanded={menu.open()} onClick={() => { menu.toggle(); }}>
            {shown().length === 0 ? `Add ${o.label.toLowerCase()}` : n.icon("edit", `Change ${o.label.toLowerCase()}`)}
          </button>
          <div ref={menu.panel} class="labels-menu" popover="manual" role="dialog" aria-label={o.title} tabIndex={-1}>
            <Show when={menu.open()}>
              <Chooser offered={n.offered()} value={has()} max={max()} label={o.title} onChange={choose} />
              <Show when={max() <= 1}>
                <button type="button" class="label-choice" aria-pressed={shown().length === 0} onClick={() => { choose([]); }}>
                  None
                </button>
              </Show>
            </Show>
          </div>
        </Show>
        <Failed reason={choosing.failed()} />
      </span>
    </Show>
  );
}

/** What a label looks like. */
export type Look = Pick<Label, "emoji" | "background" | "color">;

export interface LabelListNeeds {
  offered: () => readonly Label[];
  add: (name: string, look: Look) => Promise<Answered>;
  change: (label: Label, look: Look) => Promise<Answered>;
  remove: (label: Label) => Promise<Answered>;
}

/** The place's list of labels, to add to and take from. */
export function LabelList(props: { o: LabelsOptions; n: LabelListNeeds }) {
  const { o, n } = props;
  const [name, setName] = createSignal("");
  const [emoji, setEmoji] = createSignal("");
  const saving = useFailure();
  const save = (run: Promise<Answered>) => saving.attempt(run);
  const recolor = (l: Label, background: string | null, color: string | null) => void save(n.change(l, { emoji: l.emoji, background, color }));
  return (
    <div class="labels-body">
      <h2>{o.title}</h2>
      <p class="settings-note">{o.colors.length > 0 ? "Labels people can put on their posts here, each in its own colors." : "Labels people can put on their posts here."}</p>
      <ul class="labels-list">
        <For each={n.offered()}>
          {(l) => (
            <li class="labels-row" data-label={l.name ?? ""}>
              <Pill label={l} />
              <Show when={o.colors.length > 0}>
                <span class="label-colours" role="radiogroup" aria-label={`Background of ${l.name ?? ""}`}>
                  <button type="button" role="radio" class="label-swatch" data-none="" aria-checked={l.background === null} aria-label="No color" onClick={() => { recolor(l, null, null); }} />
                  <For each={o.colors}>
                    {(c) => <button type="button" role="radio" class="label-swatch" style={{ "--swatch": c }} aria-checked={l.background === c} aria-label={c} onClick={() => { recolor(l, c, l.color ?? o.light); }} />}
                  </For>
                </span>
                <Show when={l.background}>
                  {(background) => (
                    <span class="label-ink" role="radiogroup" aria-label={`Text of ${l.name ?? ""}`}>
                      <button type="button" role="radio" aria-checked={l.color === o.light} onClick={() => { recolor(l, background(), o.light); }}>
                        Light text
                      </button>
                      <button type="button" role="radio" aria-checked={l.color === o.dark} onClick={() => { recolor(l, background(), o.dark); }}>
                        Dark text
                      </button>
                    </span>
                  )}
                </Show>
              </Show>
              <button type="button" class="labels-remove" onClick={() => void save(n.remove(l))}>
                Remove
              </button>
            </li>
          )}
        </For>
      </ul>
      <form
        class="labels-add"
        onSubmit={(e) => {
          e.preventDefault();
          const v = name().trim();
          if (v === "" || n.offered().some((l) => l.name === v)) return;
          void save(n.add(v, { emoji: emoji().trim() === "" ? null : emoji().trim(), background: null, color: null })).then((r) => {
            if (!r.ok) return;
            setName("");
            setEmoji("");
          });
        }}
      >
        <input class="labels-add-emoji" value={emoji()} maxLength={8} placeholder="🙂" aria-label="Emoji" onInput={(e) => setEmoji(e.currentTarget.value)} />
        <input value={name()} maxLength={64} placeholder={`New ${o.label.toLowerCase()}`} aria-label={`New ${o.label.toLowerCase()}`} onInput={(e) => setName(e.currentTarget.value)} />
        <button type="submit" class="primary">
          Add
        </button>
      </form>
      <Failed reason={saving.failed()} />
    </div>
  );
}
