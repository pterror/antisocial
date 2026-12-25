/**
 * Writing something new into the space, or, placed inside items, into each item (a comment). Where
 * replies are offered, the message being answered shows over the field, and the one sent carries it.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Json, Key, Row } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { createMenu } from "../../public/menu.ts";
import { sendDraft } from "../../public/space/draft.ts";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import { Writer, type Drafts } from "../../public/space/writer.tsx";
import type { EditorCommands, Suggest } from "../../public/text/editor.tsx";
import { useCommand, type Provide } from "../../public/use-command.ts";
import { createTray, type Declared, type UploadNeeds } from "../attach.tsx";
import { called, words } from "../item.ts";
import type { Named } from "../parts/suggest.ts";
import type { Shown } from "../people.ts";

/**
 * Something another module adds to what's written here (a poll), made once per composer drawn. It's
 * started from the composer's controls and shows what it needs while started.
 */
export interface ComposerPart {
  name: string;
  label: string;
  icon: string;
  active: () => boolean;
  start: () => void;
  stop: () => void;
  /** Says what's written its own way in place of the composer (a poll of it), or null to only add to it by `attach`. */
  say: ((into: Key, text: string, more: Readonly<Record<string, Json>>) => Promise<Answered>) | null;
  /** Why what's written can't be sent yet, or null. */
  problem: () => string | null;
  /** Clears it once what it added was sent. */
  sent: () => void;
  /** What it shows while started. `send` says these words now with the files chosen (a part with a question of its own, a recording), answering whether it was; `attach` chooses a file made in the page to go with it. */
  View: (send: (text: string) => Promise<boolean>, attach: (file: File, about: Declared["about"]) => void) => JSX.Element;
}

export const composerOptions = options({
  /** What Enter does. */
  enter: opt.choice(["submit", "newline"] as const, "newline"),
  title: opt.bool(false),
  limit: opt.intOrNone(),
  /** The field's label; `{name}` is replaced by the name of what's written into. */
  label: opt.text("Write something"),
  /** Answering a chosen message is offered. */
  replies: opt.bool(false),
  /** The writer's picture beside the field. */
  avatar: opt.bool(false),
  /** Drawn as this button until pressed, if set. */
  collapsed: opt.textOrNone(),
  /** Formatting buttons under the field; `auto`: where Enter is a new line. */
  tools: opt.choice(["auto", "on", "off"] as const, "auto"),
  /** Drawn in place, or as a dialog over the space while it's opened (a site's main Post button opens it). */
  surface: opt.choice(["inline", "dialog"] as const, "inline"),
  /** Where what's written goes: what the space shows, or the viewer's own page. */
  into: opt.choice(["shown", "own"] as const, "shown"),
  /** The send button's words; none: Send where Enter sends, else Post. */
  submit: opt.textOrNone(),
  /** Parts drawn in the bar even where there's a menu (a voice message's button beside the field), by name. */
  bar: opt.texts([]),
  /** Which files can go with it, how many, how large each may be (bytes; none: as large as the server takes), and whether images take a description. */
  attach: opt.choice(["none", "media", "files"] as const, "none"),
  attachMax: opt.int(10),
  attachBytes: opt.intOrNone(),
  alt: opt.bool(false),
  /** It's sent only with a file (a photo site's posts). */
  needsFile: opt.bool(false),
  /** The label of a button gathering the composer's own controls (choosing files, starting parts) into a menu, as Discord's "+"; none: they sit in the bar. */
  menu: opt.textOrNone(),
  /** The label of the plain post where the parts are offered as kinds of post above the field, as Reddit's Text and Poll; none: parts start from the bar. */
  kinds: opt.textOrNone(),
});

export type ComposerOptions = ReturnType<typeof composerOptions.decode>;

export const composerCommands = [{ id: "feed.compose", label: "New post", category: "Timeline", keys: ["n"] }] as const;

/** One post on its way, with what goes along with it. */
export interface Posting {
  /** Has things made of files, for `with`. */
  make: (files: readonly Declared[]) => Promise<Key[]>;
  /** Says something in a place: `text`, `name`, `reply_to`, `mentions`, `with`. */
  say: (into: Key, what: Readonly<Record<string, Json>>) => Promise<Answered>;
  /** What came of it. Without a connection that's as well as can be told: it's shown, and sent later. */
  outcome: (said: Promise<Answered>) => Promise<Answered>;
}

export interface ComposerNeeds {
  /** Starts a post into a place; `answers`: whether it's in answer to something. */
  begin: (into: Key, answers: boolean) => Posting;
  /** Those named in a text, to be told of it. */
  named: (text: string) => Promise<Named>;
  provide: Provide;
  editor: EditorCommands;
  /** Where a new item goes; none: nowhere to write. */
  into: () => Key | null;
  /** The name of what's written into, for the label. */
  name: () => string;
  /** Whether a single item is shown on its own, when there's nothing to write into. */
  focused: () => boolean;
  /** Whether the compose key is bound here. */
  keyed: boolean;
  /** The message the next one answers, as a cell other modules set. */
  replying: { get: () => Key | null; set: (id: Key | null) => void };
  /** That message itself. */
  answered: () => Row | null;
  who: (id: Key) => Shown;
  me: Key;
  /** What to suggest while writing: people and roles to mention, emoji by name. */
  suggest: readonly Suggest[];
  /** Whether a dialog composer is open, and closing it. */
  isOpen: () => boolean;
  close: () => void;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** How the bytes of files that were sent are doing. */
  uploads: Omit<UploadNeeds, "icon">;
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
            <Composer o={o} n={n} into={n.into()} />
          </Modal>
        </Show>
      ) : (
        <Composer o={o} n={n} into={n.into()} />
      ),
    item: (row: Row, depth: number) => (depth > 0 ? null : <Composer o={o} n={n} into={row.thing} answers={row.thing} />),
  };
}

/** `answers`: the item it's placed in, which what's written there answers. */
function Composer(props: { o: ComposerOptions; n: ComposerNeeds; into: string | null; answers?: Key }) {
  const { o, n } = props;
  const [text, setText] = createSignal("");
  const [title, setTitle] = createSignal("");
  const [focusKey, setFocusKey] = createSignal(0);
  const [open, setOpen] = createSignal(o.collapsed === null);
  const [mention, setMention] = createSignal(true);
  const posting = useFailure();
  const tray = createTray({ accepts: o.attach === "none" ? "files" : o.attach, max: o.attachMax, maxBytes: o.attachBytes, alt: o.alt }, { ...n.uploads, icon: n.icon });
  const answering = () => (o.replies ? n.replying.get() : null);
  const answeredBy = () => n.answered()?.item?.author ?? null;
  const answeredName = () => {
    const a = answeredBy();
    return a === null ? "a message" : n.who(a).name;
  };
  useCommand(n.provide, "feed.compose", () => { setOpen(true); setFocusKey((k) => k + 1); }, () => n.keyed && o.surface === "inline" && props.into !== null);
  const parts = n.parts.map((make) => make());
  const held = () => parts.map((p) => (p.active() ? p.problem() : null)).find((x) => x !== null) ?? tray.waiting() ?? (o.needsFile && !tray.any() ? "Add a photo or video first." : null);
  /** Says it, with the files chosen: they're made things of first, and their bytes follow. Files that couldn't go are chosen again. */
  const post = async (into: Key, text: string, more: Record<string, Json>, by: ComposerPart["say"]) => {
    const it = n.begin(into, "reply_to" in more);
    const files = await tray.take(it.make);
    if (!files.ok) return posting.attempt(Promise.resolve(files));
    const all = { ...more, ...(files.things.length === 0 ? {} : { with: files.things }) };
    const out = await posting.attempt(it.outcome(by === null ? it.say(into, { ...(text === "" ? {} : { text }), ...all }) : by(into, text, all)));
    if (!out.ok) files.putBack();
    return out;
  };
  const done = (list: readonly ComposerPart[]) => {
    for (const p of list) if (p.active()) p.sent();
    if (o.collapsed !== null) setOpen(false);
    if (o.surface === "dialog") n.close();
  };
  const send = async (into: Key, d: Drafts) => {
    const replyTo = answering();
    const answers = replyTo ?? props.answers;
    const sentTitle = d.title?.take() ?? "";
    const by = answeredBy();
    n.typing?.(into, "");
    // It's shown at once, so what it answered and what it was made with are done with at once too.
    if (replyTo !== null) n.replying.set(null);
    const ok = await sendDraft(d.text, async (body) => {
      const text = body.trim();
      const named = await n.named(text);
      const mentions = [...new Set([...named.mentions, ...(replyTo !== null && mention() && by !== null && by !== n.me ? [by] : [])])];
      return post(into, text, { ...(o.title && sentTitle.trim() !== "" ? { name: sentTitle.trim() } : {}), ...(answers === undefined ? {} : { reply_to: answers }), ...(mentions.length === 0 ? {} : { mentions }), ...(named.here ? { here: true } : {}) }, parts.find((p) => p.active() && p.say !== null)?.say ?? null);
    });
    if (ok) done(parts);
    else {
      d.title?.putBack(sentTitle);
      if (replyTo !== null && answering() === null) n.replying.set(replyTo);
    }
  };
  const sendPart = (into: Key, part: ComposerPart) => async (text: string) => {
    const out = await post(into, text, {}, part.say);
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
    <Show when={props.into !== null && (o.surface === "dialog" || props.answers !== undefined || !n.focused()) ? props.into : null} keyed>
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
                <Show when={n.answered()}>{(a) => <span class="reply-bar-snippet">{words(a().item) || called(a().item)}</span>}</Show>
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
                <Avatar id={n.me} name={n.who(n.me).name} size={40} src={n.who(n.me).picture} />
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
