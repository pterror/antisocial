/**
 * Labels a place offers what's in it, carried by its items: Reddit's post flair (one per post, each
 * in the colours its moderators gave it), a Discord forum's tags (up to five per post, each with an
 * emoji). Placed inside items it is the pills (and, for the item's author, the choice); placed in the
 * layout, the place's list to edit, with each label's colours where the options offer some. Which
 * prop holds the place's list and which holds an item's labels, how many an item carries, and whether
 * the list is the space's or what's shown are options. An item keeps a label as it was when chosen
 * (its colours with it); it's matched to the place's by text. Who may edit the list is the core's
 * call: anyone who may write the place, until rights per prop (FEATURES AG-2) let a moderator alone.
 */
import { createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import { roving } from "../../roving.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { labelsJson, type FlairColours, type Label } from "../../../src/kinds.ts";
import type { Thing } from "../../things.ts";
import { createMenu } from "../../menu.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { Modal } from "../surface.tsx";
import { opt, options, type Obj } from "../options.ts";

export const labelsOptions = options({
  /** The place's prop listing the labels it offers. */
  set: opt.text("flairs"),
  /** The item's prop holding the labels it carries. */
  on: opt.text("flair"),
  /** How many one item may carry. */
  max: opt.int(1),
  /** Whose list applies: the space's, or the place shown in it (a forum channel inside a server). */
  in: opt.choice(["space", "shown"] as const, "space"),
  /** Whether an item's author can choose its labels where they're shown. */
  choose: opt.bool(true),
  label: opt.text("Flair"),
  title: opt.text("Post flair"),
  /** The backgrounds offered for a label in the list's editor, as `#rrggbb`; none: labels have no colours here. */
  colours: opt.texts([]),
  /** The text colours offered on a background: light, then dark. */
  light: opt.text("#ffffff"),
  dark: opt.text("#1a1a1a"),
});

export type LabelsOptions = ReturnType<typeof labelsOptions.decode>;
export const decodeLabels = (o: Obj): LabelsOptions => labelsOptions.decode(o);

export interface LabelsNeeds {
  me: () => string;
  /** The place whose list applies, as the options say. */
  place: () => Thing | null;
  act: (action: Action) => Promise<Outcome>;
  isOpen: () => boolean;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** The labels a place offers under `prop`. */
export const offered = (t: Thing | null, prop: string): readonly Label[] => (t?.typed?.kind === "place" ? (t.typed.labelSets?.[prop] ?? []) : []);

/** The labels an item carries under `prop`, as they were when chosen. */
export const carriedLabels = (t: Thing, prop: string): readonly Label[] => (t.typed?.kind === "message" || t.typed?.kind === "place" ? (t.typed.labels?.[prop] ?? []) : []);

/** The texts of the labels an item carries under `prop`. */
export const carried = (t: Thing, prop: string): readonly string[] => carriedLabels(t, prop).map((l) => l.text);

export function labels(o: LabelsOptions, n: LabelsNeeds) {
  return {
    item: (item: Thing, depth: number) => (depth > 0 ? null : <Pills o={o} n={n} item={item} />),
    draw: () => (
      <Show when={n.isOpen()}>
        <Settings o={o} n={n} />
      </Show>
    ),
  };
}

const colourStyle = (c: FlairColours | null): JSX.CSSProperties | undefined => (c === null ? undefined : { "--flair-bg": c.background, "--flair-ink": c.color });

/** A label as a pill: its emoji, then its text, in its colours where it has any. */
export function Pill(props: { label: Label }) {
  return (
    <span class="label-pill" data-label={props.label.text} data-coloured={props.label.colours === null ? undefined : ""} style={colourStyle(props.label.colours)}>
      <Show when={props.label.emoji !== ""}>
        <span class="label-emoji" aria-hidden="true">{props.label.emoji}</span>
      </Show>
      {props.label.text}
    </span>
  );
}

/** Choosing up to `max` of the labels offered (by text); at most one is a radio choice (choosing it again chooses it again), more are toggles. */
export function Chooser(props: { offered: readonly Label[]; value: readonly string[]; max: number; label: string; onChange: (v: string[]) => void }) {
  const one = () => props.max <= 1;
  const toggle = (text: string) => {
    const on = props.value.includes(text);
    if (one()) props.onChange([text]);
    else if (on) props.onChange(props.value.filter((v) => v !== text));
    else if (props.value.length < props.max) props.onChange([...props.value, text]);
  };
  return (
    <div class="label-chooser" role={one() ? "radiogroup" : "group"} aria-label={props.label} ref={(el) => { if (one()) onCleanup(roving(el, { items: '[role="radio"]', orientation: "both", select: true })); }}>
      <For each={props.offered}>
        {(l) => (
          <button type="button" class="label-choice" role={one() ? "radio" : undefined} aria-checked={one() ? props.value.includes(l.text) : undefined} aria-pressed={one() ? undefined : props.value.includes(l.text)} disabled={!one() && !props.value.includes(l.text) && props.value.length >= props.max} onClick={() => { toggle(l.text); }}>
            <Pill label={l} />
          </button>
        )}
      </For>
    </div>
  );
}

/** The labels chosen by text, as the place offers them now, for an item to keep. */
export const chosenLabels = (offeredNow: readonly Label[], texts: readonly string[]): Label[] => texts.flatMap((t) => offeredNow.find((l) => l.text === t) ?? []);

function Pills(props: { o: LabelsOptions; n: LabelsNeeds; item: Thing }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const choosing = useFailure(`labels:${o.on}:${props.item.id}`);
  const list = () => offered(n.place(), o.set);
  const shown = () => carriedLabels(props.item, o.on);
  const mine = () => o.choose && props.item.owner?.id === n.me() && list().length > 0;
  const choose = (v: string[]) => {
    if (o.max <= 1) menu.set(false);
    void choosing.attempt(n.act({ do: "set", scope: props.item.id, prop: o.on, value: v.length === 0 ? "" : labelsJson(chosenLabels(list(), v)) }));
  };
  return (
    <Show when={shown().length > 0 || mine()}>
      <span class="labels" data-prop={o.on}>
        <For each={shown()}>{(l) => <Pill label={l} />}</For>
        <Show when={mine()}>
          <button ref={menu.button} type="button" class="labels-open" aria-haspopup="dialog" aria-expanded={menu.open()} onClick={() => { menu.toggle(); }}>
            {shown().length === 0 ? `Add ${o.label.toLowerCase()}` : n.icon("edit", `Change ${o.label.toLowerCase()}`)}
          </button>
          <div ref={menu.panel} class="labels-menu" popover="manual" role="dialog" aria-label={o.title} tabIndex={-1}>
            <Show when={menu.open()}>
              <Chooser offered={list()} value={carried(props.item, o.on)} max={o.max} label={o.title} onChange={choose} />
              <Show when={o.max <= 1}>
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

function Settings(props: { o: LabelsOptions; n: LabelsNeeds }) {
  const { o, n } = props;
  const [adding, setAdding] = createSignal("");
  const [emoji, setEmoji] = createSignal("");
  const saving = useFailure();
  const list = () => offered(n.place(), o.set);
  const save = (next: readonly Label[]) => {
    const place = n.place();
    return place === null ? Promise.resolve({ ok: false as const, reason: "There's no place to label here." }) : saving.attempt(n.act({ do: "set", scope: place.id, prop: o.set, value: next.map((l) => labelsJson([l])) }));
  };
  const recolour = (text: string, colours: FlairColours | null) => void save(list().map((l) => (l.text === text ? { ...l, colours } : l)));
  return (
    <Modal label={o.title} class="labels-settings" onClose={n.close}>
      <div class="labels-body">
        <h2>{o.title}</h2>
        <p class="settings-note">{o.colours.length > 0 ? "Labels people can put on their posts here, each in its own colours." : "Labels people can put on their posts here."}</p>
        <ul class="labels-list">
          <For each={list()}>
            {(l) => (
              <li class="labels-row" data-label={l.text}>
                <Pill label={l} />
                <Show when={o.colours.length > 0}>
                  <span class="label-colours" role="radiogroup" aria-label={`Background of ${l.text}`}>
                    <button type="button" role="radio" class="label-swatch" data-none="" aria-checked={l.colours === null} aria-label="No colour" onClick={() => { recolour(l.text, null); }} />
                    <For each={o.colours}>
                      {(c) => <button type="button" role="radio" class="label-swatch" style={{ "--swatch": c }} aria-checked={l.colours?.background === c} aria-label={c} onClick={() => { recolour(l.text, { background: c, color: l.colours?.color ?? o.light }); }} />}
                    </For>
                  </span>
                  <Show when={l.colours}>
                    {(c) => (
                      <span class="label-ink" role="radiogroup" aria-label={`Text of ${l.text}`}>
                        <button type="button" role="radio" aria-checked={c().color === o.light} onClick={() => { recolour(l.text, { background: c().background, color: o.light }); }}>
                          Light text
                        </button>
                        <button type="button" role="radio" aria-checked={c().color === o.dark} onClick={() => { recolour(l.text, { background: c().background, color: o.dark }); }}>
                          Dark text
                        </button>
                      </span>
                    )}
                  </Show>
                </Show>
                <button type="button" class="labels-remove" onClick={() => { void save(list().filter((x) => x.text !== l.text)); }}>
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
            const v = adding().trim();
            if (v === "" || list().some((l) => l.text === v)) return;
            void save([...list(), { text: v, emoji: emoji().trim(), colours: null }]).then((r) => {
              if (!r.ok) return;
              setAdding("");
              setEmoji("");
            });
          }}
        >
          <input class="labels-add-emoji" value={emoji()} maxLength={8} placeholder="🙂" aria-label="Emoji" onInput={(e) => setEmoji(e.currentTarget.value)} />
          <input value={adding()} maxLength={64} placeholder={`New ${o.label.toLowerCase()}`} aria-label={`New ${o.label.toLowerCase()}`} onInput={(e) => setAdding(e.currentTarget.value)} />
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
