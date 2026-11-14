/**
 * Writing something new into the space, or, placed inside items, into each item (a comment). Where
 * replies are offered, the message being answered shows over the field, and the one sent carries it.
 */
import { createSignal, Show, type JSX } from "solid-js";
import { say } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { textOf, type Thing } from "../../things.ts";
import { useCommand, type Provide } from "../../use-command.ts";
import { Avatar, owner } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { opt, options, type Obj } from "../options.ts";
import type { EditorCommands, Suggest } from "../../text/editor.tsx";
import { Writer } from "../writer.tsx";
import { createRead, readyValue } from "../read.ts";
import { sendDraft } from "../draft.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { Modal } from "../surface.tsx";
import type { Drafts } from "../writer.tsx";
import { createTray, type Accepts, type UploadNeeds } from "../attach.tsx";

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
  /** Formatting buttons under the field; `auto`: where Enter is a new line. */
  tools: "auto" | "on" | "off";
  /** Drawn in place, or as a dialog over the space while it's opened (a site's main Post button opens it). */
  surface: "inline" | "dialog";
  /** Where what's written goes: what the space shows, or the viewer's own posts. */
  into: "shown" | "own";
  /** Which files can go with it, how many, how large each may be (bytes; none: as large as the node takes), and whether images take a description. */
  attach: Accepts;
  attachMax: number;
  attachBytes: number | null;
  alt: boolean;
}

export const composerOptions = options({
  enter: opt.choice(["submit", "newline"] as const, "newline"),
  title: opt.bool(false),
  limit: opt.intOrNone(),
  label: opt.text("Write something"),
  replies: opt.bool(false),
  avatar: opt.bool(false),
  collapsed: opt.textOrNone(),
  tools: opt.choice(["auto", "on", "off"] as const, "auto"),
  surface: opt.choice(["inline", "dialog"] as const, "inline"),
  into: opt.choice(["shown", "own"] as const, "shown"),
  attach: opt.choice(["none", "media", "files"] as const, "none"),
  attachMax: opt.int(10),
  attachBytes: opt.intOrNone(),
  alt: opt.bool(false),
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
  me: () => { id: string; name: string; avatar?: Picture };
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  /** What to suggest while writing: people and roles to mention, emoji by name. */
  suggest: readonly Suggest[];
  /** Whether a dialog composer is open, and closing it. */
  isOpen: () => boolean;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** Attaches a file's bytes to an item made here, reporting progress. */
  upload: UploadNeeds["upload"];
}

export function composer(o: ComposerOptions, n: ComposerNeeds) {
  return {
    draw: () =>
      o.surface === "dialog" ? (
        <Show when={n.isOpen()}>
          <Modal label={o.label} class="composer-dialog" onClose={n.close}>
            <Composer o={o} n={n} into={n.posts()} />
          </Modal>
        </Show>
      ) : (
        <Composer o={o} n={n} into={o.into === "own" ? n.posts() : n.into()} />
      ),
    item: (item: Thing, depth: number) => (depth > 0 ? null : <Composer o={o} n={n} into={item.id} />),
  };
}

function Composer(props: { o: ComposerOptions; n: ComposerNeeds; into: string | null }) {
  const { o, n } = props;
  const [text, setText] = createSignal("");
  const [title, setTitle] = createSignal("");
  const [focusKey, setFocusKey] = createSignal(0);
  const [open, setOpen] = createSignal(o.collapsed === null);
  const [mention, setMention] = createSignal(true);
  const posting = useFailure();
  const tray = o.attach === "none" ? null : createTray({ accepts: o.attach, max: o.attachMax, maxBytes: o.attachBytes, alt: o.alt }, { upload: n.upload, icon: n.icon });
  const answering = () => (o.replies ? n.replying.get() : null);
  const read = createRead(n.changes, n.thing, () => {
    const a = answering();
    return a === null ? null : [a, 0] as const;
  });
  const answered = () => readyValue(read());
  const answeredName = () => {
    const a = answered();
    return a === null ? "a message" : owner(a).name;
  };
  useCommand(n.provide, "feed.compose", () => { setOpen(true); setFocusKey((k) => k + 1); }, () => n.keyed && o.surface === "inline" && props.into !== null);
  const send = async (into: string, d: Drafts) => {
    // A post in someone's own posts is open to their readers; in a shared place, to its writers.
    const own = into === n.posts();
    const space = n.space();
    const replyTo = answering();
    const sentTitle = d.title?.take() ?? "";
    const files = tray?.declared() ?? [];
    const extra = { ...(o.title ? { title: sentTitle.trim() } : {}), ...(replyTo === null ? {} : { replyTo, replyMention: mention() }), ...(files.length === 0 ? {} : { attachments: files }) };
    let made: string | undefined;
    const ok = await sendDraft(d.text, async (body) => {
      const out = await posting.attempt(n.act(say(into, body.trim(), { openTo: own ? into : space.typed?.kind === "place" ? space.id : into, ...(own ? { writers: [`read@${into}`] } : {}), props: extra })));
      if (out.ok) made = out.made;
      return out;
    });
    if (made !== undefined) tray?.sendInto(made);
    if (!ok) d.title?.putBack(sentTitle);
    else if (replyTo !== null) n.replying.set(null);
    if (ok && o.collapsed !== null) setOpen(false);
    if (ok && o.surface === "dialog") n.close();
  };
  return (
    <Show when={props.into !== null && (o.surface === "dialog" || !n.focused()) ? props.into : null} keyed>
      {(into) => (
        <Show
          when={open()}
          fallback={
            <button type="button" class="composer-expand" onClick={() => { setOpen(true); setFocusKey((k) => k + 1); }}>
              {n.icon("add")} {o.collapsed}
            </button>
          }
        >
          <div class="composer-wrap" data-replying={answering() === null ? undefined : ""}>
            <Show when={answering() !== null}>
              <div class="reply-bar" role="status">
                <span class="reply-bar-to">
                  Replying to <b>{answeredName()}</b>
                </span>
                <button type="button" class="reply-bar-mention" aria-pressed={mention()} title={mention() ? "The author will be mentioned" : "The author won't be mentioned"} onClick={() => { setMention(!mention()); }}>
                  {n.icon("at")} {mention() ? "On" : "Off"}
                </button>
                <button type="button" class="reply-bar-cancel" onClick={() => { n.replying.set(null); }}>
                  {n.icon("close", "Cancel reply")}
                </button>
                <Show when={answered()}>{(a) => <span class="reply-bar-snippet">{textOf(a())}</span>}</Show>
              </div>
            </Show>
            <div class="composer-row">
              <Show when={o.avatar}>
                <Avatar id={n.me().id} name={n.me().name} size={40} src={n.avatarOf(n.me())} />
              </Show>
              <Writer
                commands={n.editor}
                label={o.label.replace("{name}", n.name())}
                value={text()}
                onChange={setText}
                onSend={(d) => void send(into, d)}
                enter={o.enter}
                submit={o.enter === "submit" ? "Send" : "Post"}
                limit={o.limit}
                title={o.title ? { value: title(), onChange: setTitle } : null}
                focusKey={focusKey() + (answering() === null ? 0 : 1000)}
                autofocus={o.surface === "dialog"}
                tools={o.tools === "auto" ? o.enter === "newline" : o.tools === "on"}
                suggest={n.suggest}
                more={tray?.any() === true}
                bar={tray?.Choose()}
              />
            </div>
            {tray?.View()}
            <Failed reason={posting.failed()} />
          </div>
        </Show>
      )}
    </Show>
  );
}
