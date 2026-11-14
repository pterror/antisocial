/**
 * Starting a thread: from a message (its hover tools), from nothing (the threads list's Create), or
 * as a forum's New Post. A name, labels from the place's list where the options offer them (tags,
 * required or not), and a first message; then the thread opens beside the list. Drawn where it's
 * placed: as a button until pressed (`collapsed`), or whenever another part opens it.
 */
import { createSignal, Show, type JSX } from "solid-js";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import type { Label } from "../../../src/kinds.ts";
import type { Thing } from "../../things.ts";
import type { EditorCommands } from "../../text/editor.tsx";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { Writer, type Drafts } from "../writer.tsx";
import { Failed, useFailure } from "../../failure.tsx";
import { startActions } from "../threads.ts";

interface Labelling {
  set: string;
  on: string;
  max: number;
}

const labellingOf = (v: Json | undefined): Labelling | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) && typeof v.set === "string" && typeof v.on === "string" ? { set: v.set, on: v.on, max: typeof v.max === "number" && v.max > 0 ? v.max : 1 } : null;

export const threadStartOptions = options({
  /** Drawn as this button until pressed; none: drawn only while another part has it open. */
  collapsed: opt.textOrNone(),
  title: opt.text("New Thread"),
  /** The name field's words over it, and in it. */
  nameLabel: opt.text("Thread name"),
  name: opt.text("Thread Name"),
  /** The first message's field. */
  message: opt.text("Enter a message to start the conversation!"),
  /** Labels a new thread carries, from which prop of the place, onto which of the thread's, how many (`{ set, on, max }`). */
  labels: opt.json<Labelling | null>(null, labellingOf),
  /** Whether a new thread must carry at least one label. */
  require: opt.bool(false),
  labelsLabel: opt.text("Tags"),
  submit: opt.text("Create Thread"),
  /** Minutes without a message after which it reads as archived. */
  archiveAfter: opt.int(3 * 24 * 60),
});

export type ThreadStartOptions = ReturnType<typeof threadStartOptions.decode>;
export const decodeThreadStart = (o: Obj): ThreadStartOptions => threadStartOptions.decode(o);

export interface ThreadStartNeeds {
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
  editor: EditorCommands;
  /** Whether another part opened it, and from which message (null: from nothing). */
  opened: () => { starter: string | null } | null;
  close: () => void;
  /** The channel threads start in. */
  channel: () => Thing | null;
  /** The place whose writers write in what's started. */
  openTo: () => string;
  /** Opens the thread made, beside the list. */
  open: (thread: string) => void;
  /** Choosing labels from those offered, where the space has labels to offer. */
  choose: ((props: { offered: readonly Label[]; value: readonly string[]; max: number; label: string; onChange: (v: string[]) => void }) => JSX.Element) | null;
  drawItem: (item: Thing, depth: number) => JSX.Element;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadStart(o: ThreadStartOptions, n: ThreadStartNeeds) {
  return { draw: () => <Start o={o} n={n} /> };
}

function Start(props: { o: ThreadStartOptions; n: ThreadStartNeeds }) {
  const { o, n } = props;
  const [pressed, setPressed] = createSignal(false);
  const opened = () => (o.collapsed === null ? n.opened() : pressed() ? { starter: null } : null);
  const close = () => {
    if (o.collapsed === null) n.close();
    else setPressed(false);
  };
  return (
    <Show
      when={opened()}
      keyed
      fallback={
        <Show when={o.collapsed}>
          {(label) => (
            <button type="button" class="thread-start-open primary" onClick={() => { setPressed(true); }}>
              {n.icon("threads")} {label()}
            </button>
          )}
        </Show>
      }
    >
      {(at) => <Form o={o} n={n} starter={at.starter} close={close} />}
    </Show>
  );
}

function Form(props: { o: ThreadStartOptions; n: ThreadStartNeeds; starter: string | null; close: () => void }) {
  const { o, n } = props;
  const [name, setName] = createSignal("");
  const [text, setText] = createSignal("");
  const [chosen, setChosen] = createSignal<string[]>([]);
  const starting = useFailure();
  const starter = createRead(n.changes, n.thing, () => (props.starter === null ? null : [props.starter, 1]));
  const offered = (): readonly Label[] => {
    const l = o.labels;
    const c = n.channel();
    return l === null || c?.typed?.kind !== "place" ? [] : (c.typed.labelSets?.[l.set] ?? []);
  };
  const missing = () => o.require && offered().length > 0 && chosen().length === 0;
  const start = async (message: string): Promise<boolean> => {
    const channel = n.channel();
    if (channel === null || name().trim() === "" || missing()) return false;
    const l = o.labels;
    const { thread, first } = startActions({ channel: channel.id, starter: props.starter, name: name().trim(), message, archiveAfter: o.archiveAfter, labels: l === null ? {} : { [l.on]: chosen().flatMap((t) => offered().find((x) => x.text === t) ?? []) }, openTo: n.openTo() });
    const made = await starting.attempt(n.act(thread));
    if (!made.ok || made.made === undefined) return false;
    const opening = first(made.made);
    if (opening !== null && !(await starting.attempt(n.act(opening))).ok) return false;
    props.close();
    n.open(made.made);
    return true;
  };
  const send = async (d: Drafts) => {
    const body = d.text.take();
    if (!(await start(body))) d.text.putBack(body);
  };
  return (
    <section class="thread-start" aria-label={o.title}>
      <header class="thread-start-head">
        {n.icon("threads")}
        <h2>{o.title}</h2>
        <button type="button" class="close" aria-label="Close" onClick={() => { props.close(); }}>
          {n.icon("close")}
        </button>
      </header>
      <Show when={readyValue(starter())}>{(m) => <div class="thread-start-starter">{n.drawItem(m(), 1)}</div>}</Show>
      <label class="thread-start-name">
        <span>{o.nameLabel}</span>
        <input
          value={name()}
          maxLength={100}
          placeholder={o.name}
          ref={(el) => { queueMicrotask(() => { el.focus(); }); }}
          onInput={(e) => setName(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") props.close();
            if (e.key === "Enter" && props.starter !== null) {
              e.preventDefault();
              void start("");
            }
          }}
        />
      </label>
      <Show when={o.labels !== null && offered().length > 0 && n.choose}>
        {(choose) => (
          <div class="thread-start-labels" data-required={o.require ? "" : undefined}>
            <span>{o.require ? `${o.labelsLabel} (required)` : o.labelsLabel}</span>
            {choose()({
              get offered() {
                return offered();
              },
              get value() {
                return chosen();
              },
              max: o.labels?.max ?? 1,
              label: o.labelsLabel,
              onChange: setChosen,
            })}
          </div>
        )}
      </Show>
      <Writer commands={n.editor} label={o.message} value={text()} onChange={setText} onSend={(d) => void send(d)} enter={o.collapsed === null ? "submit" : "newline"} submit={o.submit} more={props.starter !== null} tools={false} />
      <Show when={missing() && name().trim() !== ""}>
        <p class="thread-start-note">Choose at least one of the {o.labelsLabel.toLowerCase()} to post here.</p>
      </Show>
      <Failed reason={starting.failed()} />
    </section>
  );
}
