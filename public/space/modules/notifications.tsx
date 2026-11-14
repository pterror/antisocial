/**
 * What concerns the viewer: replies, reactions, follows, reposts and mentions (src/notifications.ts
 * `Notice`), newest first, under tabs that each show some causes. What each cause is called, which
 * are grouped into one row ("tomek and 2 others liked your post"), and what is heard where the viewer
 * set nothing are the composition's. Rows newer than when the viewer last looked are marked unseen;
 * looking marks them seen. Rows may be put under headings by age ("This week", "Earlier"), carry a
 * Follow button for whoever followed the viewer, and the picture of the post they're about. A tab
 * may instead show a list another part brings (`list`: its name, as the wiring hands it), such as
 * what's unread; a tab whose list isn't handed is left out.
 */
import { createEffect, createSignal, For, Show, type JSX } from "solid-js";
import type { Json } from "../../../src/actions.ts";
import type { Notice } from "../../../src/notifications.ts";
import { Avatar } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { textOf, timeAgo, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { Failed, useFailure, type Answered } from "../../failure.tsx";

interface Tab {
  label: string;
  causes: string[];
  list: string | null;
}

/** A heading over the rows at most `days` old (and older than the heading before's); null days for every row left. */
interface Section {
  label: string;
  days: number | null;
}

const sectionsOf = (v: Json | undefined): Section[] =>
  Array.isArray(v)
    ? v.flatMap((t) => (typeof t === "object" && t !== null && !Array.isArray(t) && typeof t.label === "string" ? [{ label: t.label, days: typeof t.days === "number" && t.days > 0 ? t.days : null }] : []))
    : [];

const tabsOf = (v: Json | undefined): Tab[] =>
  Array.isArray(v)
    ? v.flatMap((t): Tab[] => {
        if (typeof t !== "object" || t === null || Array.isArray(t) || typeof t.label !== "string") return [];
        if (typeof t.list === "string") return [{ label: t.label, causes: [], list: t.list }];
        return Array.isArray(t.causes) ? [{ label: t.label, causes: t.causes.filter((c): c is string => typeof c === "string"), list: null }] : [];
      })
    : [];

const wordsOf = (v: Json | undefined): Record<string, string> => (typeof v === "object" && v !== null && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string")) : {});

const TABS: Json = [{ label: "All", causes: ["*"] }, { label: "Mentions", causes: ["mention"] }];
const WORDS: Json = {
  "born/message/message": "replied to your post",
  "born/message/mark/like": "liked your post",
  "born/message/mark/react": "reacted to your message",
  "born/message/mark/vote": "voted on your post",
  born: "added to your space",
  "rel/follows": "followed you",
  "rel/includes": "reposted your post",
  "rel/reposts": "quoted your post",
  "rel/member": "added you to a list",
  rel: "linked to your post",
  "mention/you": "mentioned you",
  "mention/role": "mentioned a role you have",
  "mention/everyone": "mentioned everyone",
  "mention/here": "mentioned everyone here",
  "in/message": "posted",
};

export const notificationsOptions = options({
  title: opt.text("Notifications"),
  tabs: opt.json(TABS, tabsOf),
  /** What is heard where the viewer set nothing, as causes (src/notifications.ts). */
  defaults: opt.texts(["*"]),
  /** Kinds of place whose notices this shows (a site's own); none for every place. */
  within: opt.texts([]),
  /** What each cause is called, by the cause or a path above it; the longest that matches says it. */
  words: opt.json(WORDS, wordsOf),
  /** Causes whose notices about the same thing are drawn as one row. */
  grouped: opt.texts(["born/message/mark", "rel/follows", "rel/includes"]),
  /** Causes drawn with the item that caused them in full (a reply, a mention), not as a line. */
  shown: opt.texts(["born/message/message", "mention", "in"]),
  /** The icon of each cause, by the cause or a path above it: one of `liked`, `comment`, `profile`, `repost`, `quote`, `notifications`, `upvote`. */
  icons: opt.json({ "born/message/mark/like": "liked", "born/message/message": "comment", "rel/follows": "profile", "rel/includes": "repost", "rel/reposts": "quote", mention: "notifications", born: "comment", in: "comment" }, wordsOf),
  empty: opt.text("Nothing yet. When someone replies, mentions or follows you, it shows here."),
  /** Headings by age, newest first; none draws one list. */
  sections: opt.json([], sectionsOf),
  /** Causes whose rows carry the follow button for whoever caused them ("Follow back"). */
  follow: opt.texts([]),
  /** Causes whose rows from someone whose request the viewer hasn't answered are left to the list of requests. */
  requests: opt.texts([]),
  /** Lists other parts bring drawn above the rows of every tab, by name (`follow-requests`); one not handed is left out. */
  above: opt.texts([]),
  /** Draw the picture of the post a row is about, at its end. */
  pictures: opt.bool(false),
});

export type NotificationsOptions = ReturnType<typeof notificationsOptions.decode>;
export const decodeNotifications = (o: Obj): NotificationsOptions => notificationsOptions.decode(o);

export interface NotificationsNeeds {
  changes: (listener: () => void) => () => void;
  /** Notices for the viewer, newest first, with the things that caused them. */
  notices: (defaults: string, within: string, n: number) => Promise<{ notices: Notice[]; things: Thing[] }>;
  thing: (id: string, depth: number) => Promise<Thing>;
  /** When the viewer last looked (ms), as their setting. */
  seen: { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  drawItem: (item: Thing, depth: number) => JSX.Element;
  linkTo: (item: string) => string;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** A list another part draws under a tab, by the name a tab gives it; null where nothing brings it. */
  lists: (name: string) => (() => JSX.Element) | null;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  /** The site's button following a person (Follow back, Following), where it follows people. */
  follow?: (who: { id: string; name: string }) => JSX.Element;
  /** Whether someone's follow is a request the viewer hasn't answered: its rows are left to the list of requests. */
  pending?: (by: string) => boolean;
  /** A person's page, where the site has one. */
  person?: (id: string) => string | null;
  /** The picture of an item, if it has one. */
  picture?: (item: Thing) => string | null;
}

const DAY = 86_400_000;

/** Rows under the sections they fall in by age at `now` (ms), in order, leaving out sections with none. */
export function sectioned<R extends { notices: readonly Notice[] }>(sections: readonly Section[], rows: readonly R[], now: number): { label: string | null; rows: R[] }[] {
  if (sections.length === 0) return [{ label: null, rows: [...rows] }];
  const out = sections.map((s) => ({ label: s.label, rows: [] as R[] }));
  for (const row of rows) {
    const age = now - (row.notices[0]?.at ?? 0);
    const i = sections.findIndex((s) => s.days === null || age <= s.days * DAY);
    if (i >= 0) out[i]?.rows.push(row);
  }
  return out.filter((s) => s.rows.length > 0);
}

const prefixOf = (cause: string, keys: readonly string[]): string | undefined =>
  keys.filter((k) => k === "*" || cause === k || cause.startsWith(`${k}/`)).sort((a, b) => b.length - a.length)[0];

/** What a notice is called, from the cause most particularly named. */
export function phrase(o: NotificationsOptions, n: Notice | undefined): string {
  for (const c of n?.causes ?? []) {
    const k = prefixOf(c, Object.keys(o.words));
    if (k !== undefined) return o.words[k] ?? "";
  }
  return "";
}

/** Notices as rows: those of a grouped cause about the same thing, said the same way, become one row, newest first. */
export function rowsOf(o: NotificationsOptions, list: readonly Notice[]): { key: string; notices: Notice[] }[] {
  const rows: { key: string; notices: Notice[] }[] = [];
  const at = new Map<string, number>();
  for (const x of list) {
    const groups = x.causes.some((c) => prefixOf(c, o.grouped) !== undefined);
    const key = groups ? `${x.about ?? ""} ${phrase(o, x)}` : x.item;
    const i = at.get(key);
    if (i === undefined) {
      at.set(key, rows.length);
      rows.push({ key, notices: [x] });
    } else rows[i]?.notices.push(x);
  }
  return rows;
}

/** How many notices came after `seen` (ms), of those a viewer hears. */
export const unseen = (list: readonly Notice[], seen: Json | undefined): number => list.filter((x) => x.at > (typeof seen === "number" ? seen : 0)).length;

export function notifications(o: NotificationsOptions, n: NotificationsNeeds) {
  return { draw: () => <Notifications o={o} n={n} /> };
}

function Notifications(props: { o: NotificationsOptions; n: NotificationsNeeds }) {
  const { o, n } = props;
  const tabs = o.tabs.filter((t) => t.list === null || n.lists(t.list) !== null);
  const [tab, setTab] = createSignal(0);
  const listOf = () => {
    const name = tabs[tab()]?.list;
    return name == null ? null : n.lists(name);
  };
  const read = createRead(n.changes, n.notices, () => [JSON.stringify(o.defaults), JSON.stringify(o.within), 60]);
  const marking = useFailure();
  const lastSeen = (): number => {
    const s = n.seen.get();
    return typeof s === "number" ? s : 0;
  };
  // What was unseen when the list was opened stays marked while it's open.
  const [opened] = createSignal(lastSeen());
  createEffect(() => {
    const newest = readyValue(read())?.notices[0]?.at ?? 0;
    if (newest > lastSeen()) void marking.attempt(n.seen.set(newest));
  });
  const shown = () => {
    const t = tabs[tab()];
    const asked = (x: Notice) => n.pending?.(x.by) === true && x.causes.some((c) => prefixOf(c, o.requests) !== undefined);
    const all = (readyValue(read())?.notices ?? []).filter((x) => !asked(x));
    return t === undefined ? all : all.filter((x) => x.causes.some((c) => prefixOf(c, t.causes) !== undefined));
  };
  const above = o.above.flatMap((name) => {
    const draw = n.lists(name);
    return draw === null ? [] : [draw];
  });
  const thingOf = (id: string) => readyValue(read())?.things.find((t) => t.id === id);
  /** Who caused a notice is the owner of what caused it, as the answer viewed it. */
  const whoOf = (by: string) => readyValue(read())?.things.find((t) => t.owner?.id === by)?.owner ?? { id: by, name: "Someone" };
  const nameOf = (by: string) => whoOf(by).name;
  return (
    <section class="notifications" aria-label={o.title}>
      <header class="notifications-head">
        <h2 class="notifications-title">{o.title}</h2>
        <Show when={tabs.length > 1}>
          <div class="notifications-tabs" role="tablist">
            <For each={tabs}>
              {(t, i) => (
                <button type="button" role="tab" class="notifications-tab" aria-selected={tab() === i()} onClick={() => setTab(i())}>
                  {t.label}
                </button>
              )}
            </For>
          </div>
        </Show>
      </header>
      <For each={above}>{(draw) => draw()}</For>
      <Show when={listOf()} keyed>{(draw) => draw()}</Show>
      <Show when={listOf() === null && read().state !== "loading"} fallback={listOf() === null ? <span class="loading" /> : null}>
        <Show when={shown().length > 0} fallback={<p class="empty notifications-empty">{o.empty}</p>}>
          <For each={sectioned(o.sections, rowsOf(o, shown()), Date.now())}>
            {(section) => (
          <section class="notifications-section" aria-label={section.label ?? undefined}>
          <Show when={section.label}>{(label) => <h3 class="notifications-section-title">{label()}</h3>}</Show>
          <ol class="notifications-list">
            <For each={section.rows}>
              {(row) => {
                const first = row.notices[0];
                if (first === undefined) return null;
                const full = first.causes.some((c) => prefixOf(c, o.shown) !== undefined);
                const t = thingOf(first.item);
                return (
                  <li class="notification" data-unseen={first.at > opened() ? "" : undefined} data-cause={first.causes[0]} data-full={full ? "" : undefined}>
                    <Show when={full && t !== undefined ? t : null} fallback={<Line o={o} n={n} row={row.notices} nameOf={nameOf} avatarOf={(by) => n.avatarOf(whoOf(by))} />}>
                      {(item) => (
                        <>
                          <p class="notification-context"><CauseIcon n={n} meaning={iconFor(o, first)} /> <span>{t?.owner?.name} {phrase(o, first)}</span></p>
                          {n.drawItem(item(), 0)}
                        </>
                      )}
                    </Show>
                  </li>
                );
              }}
            </For>
          </ol>
          </section>
            )}
          </For>
        </Show>
      </Show>
      <Failed reason={marking.failed()} />
    </section>
  );
}

/** The icon for a notice, by its cause most particularly named. */
const iconFor = (o: NotificationsOptions, n: Notice | undefined): string => {
  for (const c of n?.causes ?? []) {
    const k = prefixOf(c, Object.keys(o.icons));
    if (k !== undefined) return o.icons[k] ?? "dot";
  }
  return "dot";
};

/** A notice drawn as a line: who, what they did, when, and what it was about. `nameOf` names who did it. A follow leads to whoever followed, with the site's follow button for them. */
function Line(props: { o: NotificationsOptions; n: NotificationsNeeds; row: Notice[]; nameOf: (by: string) => string; avatarOf: (by: string) => string | null }) {
  const first = () => props.row[0];
  const follows = () => first()?.causes.some((c) => prefixOf(c, props.o.follow) !== undefined) === true;
  const about = createRead(props.n.changes, props.n.thing, () => {
    const a = first()?.about;
    return a === null || a === undefined || follows() ? null : [a, 0];
  });
  const people = () => [...new Set(props.row.map((x) => x.by))];
  const name = (id: string | undefined) => <strong class="notification-who">{id === undefined ? "Someone" : props.nameOf(id)}</strong>;
  const picture = () => {
    const a = readyValue(about());
    return props.o.pictures && a !== null ? (props.n.picture?.(a) ?? null) : null;
  };
  const href = () => {
    const f = first();
    if (f === undefined) return undefined;
    if (follows()) return props.n.person?.(f.by) ?? undefined;
    return f.about === null ? undefined : props.n.linkTo(f.about);
  };
  return (
    <>
    <a class="notification-line" href={href()}>
      <span class="notification-icon"><CauseIcon n={props.n} meaning={iconFor(props.o, first())} /></span>
      <span class="notification-avatars">
        <For each={people().slice(0, 6)}>{(by) => <Avatar id={by} name={props.nameOf(by)} size={32} src={props.avatarOf(by)} />}</For>
      </span>
      <span class="notification-text">
        {name(people()[0])}
        <Show when={people().length === 2}> and {name(people()[1])}</Show>
        <Show when={people().length > 2}> and {people().length - 1} others</Show> {phrase(props.o, first())}
        <time class="notification-time" datetime={new Date(first()?.at ?? 0).toISOString()}>
          {timeAgo(first()?.at)}
        </time>
      </span>
      <Show when={readyValue(about())}>{(a) => <span class="notification-about">{textOf(a())}</span>}</Show>
      <Show when={picture()}>{(src) => <img class="notification-picture" src={src()} alt="" loading="lazy" />}</Show>
    </a>
    <Show when={follows() && people().length === 1 ? first()?.by : undefined}>{(by) => <span class="notification-follow">{props.n.follow?.({ id: by(), name: props.nameOf(by()) })}</span>}</Show>
    </>
  );
}


/** A cause's icon by meaning; each meaning is named here as written, so the icon build ships it. */
function CauseIcon(props: { n: NotificationsNeeds; meaning: string }) {
  const { icon } = props.n;
  switch (props.meaning) {
    case "liked":
      return icon("liked");
    case "comment":
      return icon("comment");
    case "profile":
      return icon("profile");
    case "repost":
      return icon("repost");
    case "quote":
      return icon("quote");
    case "upvote":
      return icon("upvote");
    default:
      return icon("notifications");
  }
}
