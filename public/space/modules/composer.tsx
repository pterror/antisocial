/**
 * Writing something new into the space, or, placed inside items, into each item (a comment). Where
 * replies are offered, the message being answered shows over the field, and the one sent carries it.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import { say } from "../../../src/inputs.ts";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { createMenu } from "../../menu.ts";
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
  /** Where what's written goes: what the space shows, or a place of the viewer's own (`own`). */
  into: "shown" | "own";
  /** Which of the viewer's own places `own` is: their posts, or their pictures (a photo site's). */
  own: "posts" | "gallery";
  /** The send button's words; none: Send where Enter sends, else Post. */
  submit: string | null;
  /** Parts drawn in the bar even where there's a menu (a voice message's button beside the field), by name. */
  bar: string[];
  /** Which files can go with it, how many, how large each may be (bytes; none: as large as the node takes), and whether images take a description. */
  attach: Accepts;
  attachMax: number;
  attachBytes: number | null;
  alt: boolean;
  /** The label of a button gathering the composer's own controls (choosing files, starting parts) into a menu, as Discord's "+"; none: they sit in the bar. */
  menu: string | null;
  /** The label of the plain post where the parts are offered as kinds of post above the field, as Reddit's Text and Poll; none: parts start from the bar. */
  kinds: string | null;
}

/**
 * Something another module adds to what's written here (a poll), made once per composer drawn. It's
 * started from the composer's controls, shows what it needs while started, and adds props to the
 * item sent.
 */
export interface ComposerPart {
  name: string;
  label: string;
  icon: string;
  active: () => boolean;
  start: () => void;
  stop: () => void;
  /** What it adds to the item sent, or null while it adds nothing. */
  props: () => Record<string, Json> | null;
  /** Why what's written can't be sent yet, or null. */
  problem: () => string | null;
  /** Clears it once what it added was sent. */
  sent: () => void;
  /** What it shows while started. `send` posts an item now with these words, this part's props and the files chosen (a part with a question of its own, a recording), answering whether it was made; `attach` chooses a file made in the page to go with it. */
  View: (send: (text: string) => Promise<boolean>, attach: (file: File, about: Record<string, Json>) => void) => JSX.Element;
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
  own: opt.choice(["posts", "gallery"] as const, "posts"),
  submit: opt.textOrNone(),
  bar: opt.texts([]),
  attach: opt.choice(["none", "media", "files"] as const, "none"),
  attachMax: opt.int(10),
  attachBytes: opt.intOrNone(),
  alt: opt.bool(false),
  menu: opt.textOrNone(),
  kinds: opt.textOrNone(),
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
  /** One of the viewer's own places, which a post there is open to the readers of. */
  own: (place: ComposerOptions["own"]) => string | null;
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
  /** What a chosen file is, measured before it's sent. */
  probe: UploadNeeds["probe"];
  /** Told what's written into a place as it changes, to say the viewer is typing there; where the composition shows it. */
  typing: ((place: string, text: string) => void) | null;
  /** Parts other modules add, each made per composer drawn. */
  parts: readonly (() => ComposerPart)[];
}

export function composer(o: ComposerOptions, n: ComposerNeeds) {
  return {
    draw: () =>
      o.surface === "dialog" ? (
        <Show when={n.isOpen()}>
          <Modal label={o.label} class="composer-dialog" onClose={n.close}>
            <Show when={n.own(o.own)} fallback={<p class="empty composer-nowhere">You have nowhere of your own to post this yet.</p>}>
              {(into) => <Composer o={o} n={n} into={into()} />}
            </Show>
          </Modal>
        </Show>
      ) : (
        <Composer o={o} n={n} into={o.into === "own" ? n.own(o.own) : n.into()} />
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
  const tray = createTray({ accepts: o.attach === "none" ? "files" : o.attach, max: o.attachMax, maxBytes: o.attachBytes, alt: o.alt }, { upload: n.upload, probe: n.probe, icon: n.icon });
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
  const parts = n.parts.map((make) => make());
  const partProps = (list: readonly ComposerPart[]) => Object.assign({}, ...list.map((p) => (p.active() ? (p.props() ?? {}) : {}))) as Record<string, Json>;
  const held = () => parts.map((p) => (p.active() ? p.problem() : null)).find((x) => x !== null) ?? tray.waiting();
  /** Makes the item: a post in someone's own posts is open to their readers; in a shared place, to its writers. */
  const post = (into: string, body: string, extra: Record<string, Json>) => {
    const own = into === n.own(o.own);
    const space = n.space();
    return posting.attempt(n.act(say(into, body, { openTo: own ? into : space.typed?.kind === "place" ? space.id : into, ...(own ? { writers: [`read@${into}`] } : {}), props: extra })));
  };
  const done = (list: readonly ComposerPart[]) => {
    for (const p of list) if (p.active()) p.sent();
    if (o.collapsed !== null) setOpen(false);
    if (o.surface === "dialog") n.close();
  };
  const send = async (into: string, d: Drafts) => {
    const replyTo = answering();
    const sentTitle = d.title?.take() ?? "";
    const files = tray.declared();
    const extra = { ...(o.title ? { title: sentTitle.trim() } : {}), ...(replyTo === null ? {} : { replyTo, replyMention: mention() }), ...(files.length === 0 ? {} : { attachments: files }), ...partProps(parts) };
    let made: string | undefined;
    const ok = await sendDraft(d.text, async (body) => {
      const out = await post(into, body.trim(), extra);
      if (out.ok) made = out.made;
      return out;
    });
    if (made !== undefined) tray.sendInto(made);
    if (ok) n.typing?.(into, "");
    if (!ok) d.title?.putBack(sentTitle);
    else if (replyTo !== null) n.replying.set(null);
    if (ok) done(parts);
  };
  const sendPart = (into: string, part: ComposerPart) => async (text: string) => {
    const files = tray.declared();
    let made: string | undefined;
    const out = await post(into, text, { ...(files.length === 0 ? {} : { attachments: files }), ...partProps([part]) });
    if (out.ok) made = out.made;
    if (made !== undefined) tray.sendInto(made);
    if (out.ok) done([part]);
    return out.ok;
  };
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const startButton = (p: ComposerPart) => (
    <button type="button" class="composer-part" data-part={p.name} aria-pressed={p.active()} onClick={() => { menu.set(false); if (p.active()) p.stop(); else p.start(); }}>
      {n.icon(p.icon)} <span class="composer-part-label">{p.label}</span>
    </button>
  );
  const own = (inMenu: boolean) => (
    <>
      {o.attach === "none" ? null : tray.Choose(o.menu === null ? undefined : o.attach === "media" ? "Add photos or video" : "Upload a File")}
      <Show when={o.kinds === null}>
        <For each={parts.filter((p) => !inMenu || !o.bar.includes(p.name))}>{startButton}</For>
      </Show>
    </>
  );
  const bar = () => (
    <Show when={o.menu} fallback={own(false)}>
      {(label) => (
        <>
          <span class="composer-menu">
            <button ref={menu.button} type="button" class="composer-menu-open" aria-haspopup="menu" aria-expanded={menu.open()} onClick={() => { menu.toggle(); }}>
              {n.icon("add", label())}
            </button>
            <div ref={menu.panel} class="composer-menu-panel" popover="manual" role="menu" aria-label={label()}>
              {own(true)}
            </div>
          </span>
          <For each={parts.filter((p) => o.bar.includes(p.name))}>{startButton}</For>
        </>
      )}
    </Show>
  );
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
            <Show when={o.kinds !== null && parts.length > 0 ? o.kinds : null}>
              {(plain) => (
                <nav class="composer-kinds" aria-label="Kind of post">
                  <button type="button" class="composer-part" data-part="" aria-pressed={!parts.some((p) => p.active())} onClick={() => { for (const p of parts) p.stop(); }}>
                    <span class="composer-part-label">{plain()}</span>
                  </button>
                  <For each={parts}>{startButton}</For>
                </nav>
              )}
            </Show>
            <div class="composer-row">
              <Show when={o.avatar}>
                <Avatar id={n.me().id} name={n.me().name} size={40} src={n.avatarOf(n.me())} />
              </Show>
              <Writer
                commands={n.editor}
                label={o.label.replace("{name}", n.name())}
                value={text()}
                onChange={(t) => { setText(t); n.typing?.(into, t); }}
                onSend={(d) => void send(into, d)}
                enter={o.enter}
                submit={o.submit ?? (o.enter === "submit" ? "Send" : "Post")}
                limit={o.limit}
                title={o.title ? { value: title(), onChange: setTitle } : null}
                focusKey={focusKey() + (answering() === null ? 0 : 1000)}
                autofocus={o.surface === "dialog"}
                tools={o.tools === "auto" ? o.enter === "newline" : o.tools === "on"}
                suggest={n.suggest}
                more={tray.any()}
                bar={bar()}
                hold={held()}
                under={<For each={parts}>{(p) => <Show when={p.active()}>{p.View(sendPart(into, p), tray.add)}</Show>}</For>}
              />
            </div>
            {tray.View()}
            <Failed reason={posting.failed()} />
          </div>
        </Show>
      )}
    </Show>
  );
}
