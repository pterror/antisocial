/**
 * Starting a thread: about a message (its hover tools), about none (the threads list's Create), or as
 * a forum's New Post. A name, labels from those the channel offers (required or not), and a first
 * message; then the thread opens beside the list. Drawn where it's placed: as a button until pressed
 * (`collapsed`), or whenever another part opens it.
 */
import { createSignal, Show, type JSX } from "solid-js";
import { newKey, type Key, type Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Writer, type Drafts } from "../../public/space/writer.tsx";
import type { EditorCommands, Suggest } from "../../public/text/editor.tsx";
import { Chooser, type Label } from "../parts/labels.tsx";

export const threadStartOptions = options({
  /** Drawn as this button until pressed; none: drawn only while another part has it open. */
  collapsed: opt.textOrNone(),
  title: opt.text("New Thread"),
  /** The name field's words over it, and in it. */
  nameLabel: opt.text("Thread name"),
  name: opt.text("Thread Name"),
  /** The first message's field. */
  message: opt.text("Enter a message to start the conversation!"),
  /** How many of the channel's labels a new thread can be given; 0 offers none. */
  labels: opt.int(0),
  /** Whether a new thread must have at least one label. */
  require: opt.bool(false),
  labelsLabel: opt.text("Tags"),
  submit: opt.text("Create Thread"),
  /** Minutes without a message after which it's closed. */
  archiveAfter: opt.int(3 * 24 * 60),
});

export type ThreadStartOptions = ReturnType<typeof threadStartOptions.decode>;

/** What a new thread is: `on` the message it's about, or null for the channel. */
export interface NewThread {
  key: Key;
  on: Key | null;
  name: string;
  labels: readonly Key[];
  /** Minutes. */
  idle: number;
}

export interface ThreadStartNeeds {
  /** Makes the thread. */
  start: (t: NewThread) => Promise<Answered>;
  say: (thread: Key, text: string) => Promise<Answered>;
  /** The message a thread is about. */
  message: (id: Key) => () => Row | null;
  editor: EditorCommands;
  suggest: readonly Suggest[];
  /** Whether another part opened it, and about which message (null: about none). */
  opened: () => { on: Key | null } | null;
  close: () => void;
  /** Opens the thread made, beside the list. */
  open: (thread: Key) => void;
  /** The labels the channel offers. */
  offered: () => readonly Label[];
  drawItem: (row: Row, depth: number) => JSX.Element;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadStart(o: ThreadStartOptions, n: ThreadStartNeeds) {
  return { draw: () => <Start o={o} n={n} /> };
}

function Start(props: { o: ThreadStartOptions; n: ThreadStartNeeds }) {
  const { o, n } = props;
  const [pressed, setPressed] = createSignal<{ on: null } | null>(null);
  const opened = () => (o.collapsed === null ? n.opened() : pressed());
  const close = () => {
    if (o.collapsed === null) n.close();
    else setPressed(null);
  };
  return (
    <Show
      when={opened()}
      keyed
      fallback={
        <Show when={o.collapsed}>
          {(label) => (
            <button type="button" class="thread-start-open primary" onClick={() => { setPressed({ on: null }); }}>
              {n.icon("threads")} {label()}
            </button>
          )}
        </Show>
      }
    >
      {(at) => <Form o={o} n={n} on={at.on} close={close} />}
    </Show>
  );
}

function Form(props: { o: ThreadStartOptions; n: ThreadStartNeeds; on: Key | null; close: () => void }) {
  const { o, n } = props;
  const [name, setName] = createSignal("");
  const [text, setText] = createSignal("");
  const [chosen, setChosen] = createSignal<readonly Key[]>([]);
  const starting = useFailure();
  const about = props.on === null ? () => null : n.message(props.on);
  const offered = () => (o.labels === 0 ? [] : n.offered());
  const most = () => Math.min(o.labels, offered()[0]?.most ?? Infinity);
  const missing = () => o.require && offered().length > 0 && chosen().length === 0;
  /** Once it's made, trying again after its first message was refused says that message, and makes no other thread. */
  let made: Key | null = null;
  const start = async (message: string): Promise<boolean> => {
    if (name().trim() === "" || missing()) return false;
    if (made === null) {
      const key = newKey();
      if (!(await starting.attempt(n.start({ key, on: props.on, name: name().trim(), labels: chosen(), idle: o.archiveAfter }))).ok) return false;
      made = key;
    }
    if (message.trim() !== "" && !(await starting.attempt(n.say(made, message.trim()))).ok) return false;
    props.close();
    n.open(made);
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
      <Show when={about()}>{(m) => <div class="thread-start-starter">{n.drawItem(m(), 1)}</div>}</Show>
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
            if (e.key === "Enter" && props.on !== null) {
              e.preventDefault();
              void start("");
            }
          }}
        />
      </label>
      <Show when={offered().length > 0}>
        <div class="thread-start-labels" data-required={o.require ? "" : undefined}>
          <span>{o.require ? `${o.labelsLabel} (required)` : o.labelsLabel}</span>
          <Chooser offered={offered()} value={chosen()} max={most()} label={o.labelsLabel} onChange={setChosen} />
        </div>
      </Show>
      <Writer commands={n.editor} label={o.message} value={text()} onChange={setText} onSend={(d) => void send(d)} enter={o.collapsed === null ? "submit" : "newline"} submit={o.submit} more={props.on !== null} tools={false} suggest={n.suggest} />
      <Show when={missing() && name().trim() !== ""}>
        <p class="thread-start-note">Choose at least one of the {o.labelsLabel.toLowerCase()} to post here.</p>
      </Show>
      <Failed reason={starting.failed()} />
    </section>
  );
}
