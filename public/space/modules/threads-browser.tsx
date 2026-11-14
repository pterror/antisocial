/**
 * The shown channel's threads, from a button in its header: those the viewer joined and the other
 * active ones, and the archived ones apart, each with its latest message; found by name; one opens
 * beside the list, and Create starts one from nothing.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import { textOf, type Thing } from "../../things.ts";
import { Avatar, owner, Time } from "../../common.tsx";
import { createMenu } from "../../menu.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { isArchived, joined, lastActive, nameOf, PARENT, said } from "../threads.ts";

export const threadsBrowserOptions = options({
  label: opt.text("Threads"),
});

export type ThreadsBrowserOptions = ReturnType<typeof threadsBrowserOptions.decode>;
export const decodeThreadsBrowser = (o: Obj): ThreadsBrowserOptions => threadsBrowserOptions.decode(o);

export interface ThreadsBrowserNeeds {
  changes: (listener: () => void) => () => void;
  backlinks: (scope: string, rel: string, depth: number) => Promise<Thing[]>;
  /** The channel whose threads these are. */
  shown: () => Thing | null;
  me: () => string;
  now: () => number;
  open: (thread: string) => void;
  /** Starting a thread from nothing, where the space offers it. */
  start: (() => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function threadsBrowser(o: ThreadsBrowserOptions, n: ThreadsBrowserNeeds) {
  return { draw: () => <Browser o={o} n={n} /> };
}

/** A channel's threads by what the viewer makes of them, each newest first by its latest message. */
export function grouped(threads: readonly Thing[], me: string, now: number, find: string): { joined: Thing[]; active: Thing[]; archived: Thing[] } {
  const q = find.trim().toLowerCase();
  const list = threads.filter((t) => t.held && (q === "" || nameOf(t).toLowerCase().includes(q))).sort((a, b) => lastActive(b) - lastActive(a));
  const archived = list.filter((t) => isArchived(t, now));
  const live = list.filter((t) => !isArchived(t, now));
  return { joined: live.filter((t) => joined(t, me)), active: live.filter((t) => !joined(t, me)), archived };
}

function Browser(props: { o: ThreadsBrowserOptions; n: ThreadsBrowserNeeds }) {
  const { o, n } = props;
  const menu = createMenu<HTMLButtonElement, HTMLDivElement>();
  const [find, setFind] = createSignal("");
  const [tab, setTab] = createSignal<"active" | "archived">("active");
  const threads = createRead(n.changes, n.backlinks, () => {
    const s = n.shown();
    return s === null || !menu.open() ? null : [s.id, PARENT, 2];
  });
  const groups = () => grouped(readyValue(threads()) ?? [], n.me(), n.now(), find());
  const open = (id: string) => {
    menu.set(false);
    n.open(id);
  };
  const section = (title: string, list: Thing[]) => (
    <Show when={list.length > 0}>
      <section class="threads-browser-section">
        <h3>{`${String(list.length)} ${title}`}</h3>
        <ul>
          <For each={list}>{(t) => <Row n={n} thread={t} open={open} />}</For>
        </ul>
      </section>
    </Show>
  );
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
                  {section(groups().archived.length === 1 ? "archived thread" : "archived threads", groups().archived)}
                </Show>
              }
            >
              <Show when={groups().joined.length + groups().active.length > 0} fallback={<p class="threads-browser-empty">There are no active threads.</p>}>
                {section(groups().joined.length === 1 ? "joined thread" : "joined threads", groups().joined)}
                {section(groups().active.length === 1 ? "other active thread" : "other active threads", groups().active)}
              </Show>
            </Show>
          </div>
        </Show>
      </div>
    </div>
  );
}

function Row(props: { n: ThreadsBrowserNeeds; thread: Thing; open: (id: string) => void }) {
  const latest = () => said(props.thread).at(-1);
  return (
    <li>
      <button type="button" class="threads-browser-row" data-thread={props.thread.id} onClick={() => { props.open(props.thread.id); }}>
        <span class="threads-browser-name">{nameOf(props.thread)}</span>
        <Show when={latest()} fallback={<span class="threads-browser-latest" data-empty>No messages yet</span>}>
          {(m) => (
            <span class="threads-browser-latest">
              <Avatar id={owner(m()).id} name={owner(m()).name} size={16} />
              <b>{owner(m()).name}</b>
              <span class="threads-browser-text">{textOf(m())}</span>
              <span aria-hidden="true">·</span>
              <Time at={lastActive(props.thread)} as="ago" />
            </span>
          )}
        </Show>
      </button>
    </li>
  );
}
