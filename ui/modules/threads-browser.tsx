/**
 * The shown channel's threads, from a button in its header: those the viewer joined and the other
 * active ones, and the archived ones apart, each with its latest message; found by name; one opens
 * beside the list, and Create starts one about no message.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key, Row } from "../../client/index.ts";
import { Avatar, Time } from "../../public/common.tsx";
import { createMenu } from "../../public/menu.ts";
import { opt, options } from "../../public/space/options.ts";
import { when, words } from "../item.ts";
import type { Inside, Thread } from "../parts/threads.ts";

export const threadsBrowserOptions = options({
  label: opt.text("Threads"),
});

export type ThreadsBrowserOptions = ReturnType<typeof threadsBrowserOptions.decode>;

export interface ThreadsBrowserNeeds {
  /** The channel's threads, asked for while the list is open: the one something last happened in first. */
  threads: () => () => readonly Thread[];
  /** A thread's newest messages. */
  inside: (thread: () => Key) => Inside;
  nameOf: (person: Key) => string;
  open: (thread: Key) => void;
  /** Starting a thread about no message, where the space offers it. */
  start: (() => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadsBrowser(o: ThreadsBrowserOptions, n: ThreadsBrowserNeeds) {
  return { draw: () => <Browser o={o} n={n} /> };
}

/** Threads by what the viewer makes of them, in the order they come in. */
export function grouped(threads: readonly Thread[], find: string): { joined: Thread[]; active: Thread[]; archived: Thread[] } {
  const q = find.trim().toLowerCase();
  const list = threads.filter((t) => q === "" || (t.name ?? "").toLowerCase().includes(q));
  return { joined: list.filter((t) => !t.closed && t.mine), active: list.filter((t) => !t.closed && !t.mine), archived: list.filter((t) => t.closed) };
}

function Browser(props: { o: ThreadsBrowserOptions; n: ThreadsBrowserNeeds }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const [find, setFind] = createSignal("");
  return (
    <div class="threads-browser">
      <button ref={menu.button} type="button" class="threads-browser-open" aria-haspopup="dialog" aria-expanded={menu.open()} title={o.label} onClick={() => { menu.toggle(); }}>
        {n.icon("threads", o.label)}
      </button>
      <div ref={menu.panel} class="threads-browser-panel" popover="manual" role="dialog" aria-label={o.label}>
        <Show when={menu.open()}>
          <header class="threads-browser-head">
            {n.icon("threads")}
            <h2>{o.label}</h2>
            <input class="threads-browser-find" type="search" placeholder="Search For Thread Name" aria-label="Search for thread name" value={find()} onInput={(e) => setFind(e.currentTarget.value)} />
            <Show when={n.start}>
              {(start) => (
                <button type="button" class="threads-browser-create primary" onClick={() => { menu.set(false); start()(); }}>
                  Create
                </button>
              )}
            </Show>
            <button type="button" class="close" aria-label="Close" onClick={() => { menu.set(false); }}>
              {n.icon("close")}
            </button>
          </header>
          <List n={n} find={find()} open={(id) => { menu.set(false); n.open(id); }} />
        </Show>
      </div>
    </div>
  );
}

function List(props: { n: ThreadsBrowserNeeds; find: string; open: (id: Key) => void }) {
  const { n } = props;
  const [tab, setTab] = createSignal<"active" | "archived">("active");
  const threads = n.threads();
  const groups = () => grouped(threads(), props.find);
  const section = (title: string, list: () => Thread[]) => (
    <Show when={list().length > 0}>
      <section class="threads-browser-section">
        <h3>{`${String(list().length)} ${title}${list().length === 1 ? "" : "s"}`}</h3>
        <ul>
          <For each={list()}>{(t) => <Listed n={n} thread={t} open={props.open} />}</For>
        </ul>
      </section>
    </Show>
  );
  return (
    <>
      <div class="threads-browser-tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab() === "active"} onClick={() => setTab("active")}>
          Active
        </button>
        <button type="button" role="tab" aria-selected={tab() === "archived"} onClick={() => setTab("archived")}>
          Archived
        </button>
      </div>
      <div class="threads-browser-body" role="tabpanel">
        <Show
          when={tab() === "active"}
          fallback={
            <Show when={groups().archived.length > 0} fallback={<p class="threads-browser-empty">No archived threads.</p>}>
              {section("archived thread", () => groups().archived)}
            </Show>
          }
        >
          <Show when={groups().joined.length + groups().active.length > 0} fallback={<p class="threads-browser-empty">There are no active threads.</p>}>
            {section("joined thread", () => groups().joined)}
            {section("other active thread", () => groups().active)}
          </Show>
        </Show>
      </div>
    </>
  );
}

function Listed(props: { n: ThreadsBrowserNeeds; thread: Thread; open: (id: Key) => void }) {
  const { n } = props;
  const inside = n.inside(() => props.thread.thing);
  const name = (m: Row) => n.nameOf(m.item?.author ?? "");
  return (
    <li>
      <button type="button" class="threads-browser-row" data-thread={props.thread.thing} onClick={() => { props.open(props.thread.thing); }}>
        <span class="threads-browser-name">{props.thread.name}</span>
        <Show when={inside.messages().at(-1)} fallback={<span class="threads-browser-latest" data-empty>{inside.ready() ? "No messages yet" : ""}</span>}>
          {(m) => (
            <span class="threads-browser-latest">
              <Avatar id={m().item?.author ?? ""} name={name(m())} size={16} />
              <b>{name(m())}</b>
              <span class="threads-browser-text">{words(m().item)}</span>
              <span aria-hidden="true">·</span>
              <Time at={when(m().item)} as="ago" />
            </span>
          )}
        </Show>
      </button>
    </li>
  );
}
