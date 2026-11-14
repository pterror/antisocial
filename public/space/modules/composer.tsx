/**
 * Writing something new into the space, or, placed inside items, into each item (a comment). Where
 * replies are offered, the message being answered shows over the field, and the one sent carries it.
 */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { say } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { textOf, type Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import { Avatar, owner } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import type { EditorCommands } from "../../text/editor.tsx";
import { Writer } from "../writer.tsx";
import { useRead } from "../read.ts";
import { sendDraft } from "../draft.ts";
import { Failed, useFailure } from "../../failure.tsx";
import type { Drafts } from "../writer.tsx";

export interface ComposerOptions {
  enter: "submit" | "newline";
  title: boolean;
  limit: number | null;
  /** The field's label; `{name}` is replaced by the shown space's name. */
  label: string;
  /** Answering a chosen message is offered. */
  replies: boolean;
  /** The writer's picture beside the field. */
  avatar: boolean;
  /** Drawn as this button until pressed, if set. */
  collapsed: string | null;
}

export const composerOptions = options({
  enter: opt.choice(["submit", "newline"] as const, "newline"),
  title: opt.bool(false),
  limit: opt.intOrNone(),
  label: opt.text("Write something"),
  replies: opt.bool(false),
  avatar: opt.bool(false),
  collapsed: opt.textOrNone(),
});

export const decodeComposer = (o: Obj): ComposerOptions => composerOptions.decode(o);

export const composerCommands = [{ id: "feed.compose", label: "New post", category: "Timeline", keys: ["n"] }] as const;

export interface ComposerNeeds {
  act: (action: Action) => Promise<Outcome>;
  provide: Provide;
  editor: EditorCommands;
  space: () => Thing;
  /** Where a new item goes; none: nowhere to write. */
  into: () => string | null;
  /** The name of what's written into, for the label. */
  name: () => string;
  /** The viewer's own posts, which a post there is open to the readers of. */
  posts: () => string | null;
  /** Whether a single item is shown on its own, when there's nothing to write into. */
  focused: () => boolean;
  /** Whether the compose key is bound here. */
  keyed: boolean;
  /** The message the next one answers, as a cell other modules set. */
  replying: { get: () => string | null; set: (id: string | null) => void };
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  me: () => { id: string; name: string };
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function composer(o: ComposerOptions, n: ComposerNeeds) {
  return {
    draw: () => <Composer o={o} n={n} into={n.into()} />,
    item: (item: Thing, depth: number) => (depth > 0 ? null : <Composer o={o} n={n} into={item.id} />),
  };
}

function Composer(props: { o: ComposerOptions; n: ComposerNeeds; into: string | null }) {
  const { o, n, into } = props;
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [focusKey, setFocusKey] = useState(0);
  const [open, setOpen] = useState(o.collapsed === null);
  const [mention, setMention] = useState(true);
  const posting = useFailure();
  const answering = o.replies ? n.replying.get() : null;
  const read = useRead(n.changes, n.thing, answering === null ? null : [answering, 0]);
  const answered = read.state === "ready" ? read.value : null;
  useCommand(n.provide, "feed.compose", () => { setOpen(true); setFocusKey((k) => k + 1); }, () => n.keyed && into !== null);
  if (into === null || n.focused()) return null;
  if (!open) {
    return (
      <button type="button" class="composer-expand" onClick={() => { setOpen(true); setFocusKey((k) => k + 1); }}>
        {n.icon("add")} {o.collapsed}
      </button>
    );
  }
  // A post in someone's own posts is open to their readers; in a shared place, to its writers.
  const own = into === n.posts();
  const space = n.space();
  const send = async (d: Drafts) => {
    const sentTitle = d.title?.take() ?? "";
    const extra = { ...(o.title ? { title: sentTitle.trim() } : {}), ...(answering === null ? {} : { replyTo: answering, replyMention: mention }) };
    const ok = await sendDraft(d.text, (body) =>
      posting.attempt(n.act(say(into, body.trim(), { openTo: own ? into : space.typed?.kind === "place" ? space.id : into, ...(own ? { writers: [`read@${into}`] } : {}), props: extra }))),
    );
    if (!ok) d.title?.putBack(sentTitle);
    else if (answering !== null) n.replying.set(null);
    if (ok && o.collapsed !== null) setOpen(false);
  };
  const me = n.me();
  return (
    <div class="composer-wrap" data-replying={answering === null ? undefined : ""}>
      {answering !== null && (
        <div class="reply-bar" role="status">
          <span class="reply-bar-to">
            Replying to <b>{answered === null ? "a message" : owner(answered).name}</b>
          </span>
          <button type="button" class="reply-bar-mention" aria-pressed={mention} title={mention ? "The author will be mentioned" : "The author won't be mentioned"} onClick={() => { setMention(!mention); }}>
            {n.icon("at")} {mention ? "On" : "Off"}
          </button>
          <button type="button" class="reply-bar-cancel" onClick={() => { n.replying.set(null); }}>
            {n.icon("close", "Cancel reply")}
          </button>
          {answered !== null && <span class="reply-bar-snippet">{textOf(answered)}</span>}
        </div>
      )}
      <div class="composer-row">
        {o.avatar && <Avatar id={me.id} name={me.name} size={40} />}
        <Writer
          key={into}
          commands={n.editor}
          label={o.label.replace("{name}", n.name())}
          value={text}
          onChange={setText}
          onSend={(d) => void send(d)}
          enter={o.enter}
          submit={o.enter === "submit" ? "Send" : "Post"}
          limit={o.limit}
          title={o.title ? { value: title, onChange: setTitle } : null}
          focusKey={focusKey + (answering === null ? 0 : 1000)}
        />
      </div>
      <Failed reason={posting.failed} />
    </div>
  );
}
