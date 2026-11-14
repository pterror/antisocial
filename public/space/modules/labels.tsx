/**
 * Labels a place offers what's in it, carried by its items: Reddit's post flair (one per post), a
 * Discord forum's tags (up to five per post, each with an emoji). Placed inside items it is the
 * pills (and, for the item's author, the choice); placed in the layout, the place's list to edit, for
 * whoever may set the place's props. Which prop holds the place's list and which holds an item's
 * labels, how many an item carries, and whether the list is the space's or what's shown are options.
 * Who may edit the list is the core's call: anyone who may write the place, until rights per prop
 * (FEATURES AG-2) let a moderator alone.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Label } from "../../../src/kinds.ts";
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

/** The labels an item carries under `prop`. */
export const carried = (t: Thing, prop: string): readonly string[] => (t.typed?.kind === "message" || t.typed?.kind === "place" ? (t.typed.labels?.[prop] ?? []) : []);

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

/** A label as a pill: its emoji, then its name. */
export function Pill(props: { label: Label }) {
  return (
    <span class="label-pill" data-label={props.label.name}>
      <Show when={props.label.emoji !== ""}>
        <span class="label-emoji" aria-hidden="true">{props.label.emoji}</span>
      </Show>
      {props.label.name}
    </span>
  );
}

/** Choosing up to `max` of the labels offered; at most one is a radio choice, more are toggles. */
export function Chooser(props: { offered: readonly Label[]; value: readonly string[]; max: number; label: string; onChange: (v: string[]) => void }) {
  const one = () => props.max <= 1;
  const toggle = (name: string) => {
    const on = props.value.includes(name);
    if (one()) props.onChange(on ? [] : [name]);
    else if (on) props.onChange(props.value.filter((v) => v !== name));
    else if (props.value.length < props.max) props.onChange([...props.value, name]);
  };
  return (
    <div class="label-chooser" role="group" aria-label={props.label}>
      <For each={props.offered}>
        {(l) => (
          <button type="button" class="label-choice" role={one() ? "menuitemradio" : "menuitemcheckbox"} aria-checked={props.value.includes(l.name)} disabled={!one() && !props.value.includes(l.name) && props.value.length >= props.max} onClick={() => { toggle(l.name); }}>
            <Pill label={l} />
          </button>
        )}
      </For>
    </div>
  );
}

function Pills(props: { o: LabelsOptions; n: LabelsNeeds; item: Thing }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const choosing = useFailure(`labels:${o.on}:${props.item.id}`);
  const list = () => offered(n.place(), o.set);
  const shown = () => carried(props.item, o.on).map((name) => list().find((l) => l.name === name) ?? { name, emoji: "" });
  const mine = () => o.choose && props.item.owner?.id === n.me() && list().length > 0;
  const choose = (v: string[]) => {
    if (o.max <= 1) menu.set(false);
    void choosing.attempt(n.act({ do: "set", scope: props.item.id, prop: o.on, value: v }));
  };
  return (
    <Show when={shown().length > 0 || mine()}>
      <span class="labels" data-prop={o.on}>
        <For each={shown()}>{(l) => <Pill label={l} />}</For>
        <Show when={mine()}>
          <button ref={menu.button} type="button" class="labels-open" aria-haspopup="menu" aria-expanded={menu.open()} onClick={() => { menu.toggle(); }}>
            {shown().length === 0 ? `Add ${o.label.toLowerCase()}` : n.icon("edit", `Change ${o.label.toLowerCase()}`)}
          </button>
          <div ref={menu.panel} class="labels-menu" popover="manual" role="menu" aria-label={o.title}>
            <Show when={menu.open()}>
              <Chooser offered={list()} value={carried(props.item, o.on)} max={o.max} label={o.title} onChange={choose} />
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
    return place === null ? Promise.resolve({ ok: false as const, reason: "There's no place to label here." }) : saving.attempt(n.act({ do: "set", scope: place.id, prop: o.set, value: next.map((l) => (l.emoji === "" ? l.name : { name: l.name, emoji: l.emoji })) }));
  };
  return (
    <Modal label={o.title} class="labels-settings" onClose={n.close}>
      <div class="labels-body">
        <h2>{o.title}</h2>
        <p class="settings-note">Labels people can put on their posts here.</p>
        <ul class="labels-list">
          <For each={list()}>
            {(l) => (
              <li class="labels-row">
                <Pill label={l} />
                <button type="button" onClick={() => { void save(list().filter((x) => x.name !== l.name)); }}>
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
            if (v === "" || list().some((l) => l.name === v)) return;
            void save([...list(), { name: v, emoji: emoji().trim() }]).then((r) => {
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
