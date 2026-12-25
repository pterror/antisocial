/**
 * What concerns the viewer: replies, reactions, follows and mentions, newest first, under tabs that
 * each show some of the reasons for being told. What each reason is called, and which are grouped
 * into one row ("tomek and 2 others liked your post"), are the composition's. Rows newer than when
 * the viewer last looked are marked unseen; looking marks them seen. Rows may be put under headings
 * by age ("This week", "Earlier"). A tab may instead show a list another part brings (`list`: its
 * name), such as what's unread; a tab whose list nothing brings is left out.
 */
import { createEffect, createMemo, createSignal, For, Show, untrack, type JSX } from "solid-js";
import type { Json, Key, Row } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { timeAgo } from "../../public/things.ts";
import type { Shown } from "../people.ts";

/** Why somebody is told of something, as the server has it, with `mention` told apart by who was mentioned: them, a role of theirs, or everyone. */
export type Why = string;

export interface Notice {
  /** When, in ms. */
  at: number;
  why: Why;
  /** Who did it; null for the server itself. */
  by: Key | null;
  /** The thing it happened to. */
  about: Key;
  /** What was said, where something was: the reply, the message with the mention. */
  item: Key | null;
  /** The words of that, or of what it's about. */
  text: string;
}

interface Tab {
  label: string;
  why: string[];
  list: string | null;
}

/** A heading over the rows at most `days` old (and older than the heading before's); null days for every row left. */
interface Section {
  label: string;
  days: number | null;
}

const isObj = (v: Json | undefined): v is Record<string, Json> => typeof v === "object" && v !== null && !Array.isArray(v);
const texts = (v: Json | undefined): string[] => (Array.isArray(v) ? v.filter((c): c is string => typeof c === "string") : []);

const sectionsOf = (v: Json | undefined): Section[] => (Array.isArray(v) ? v.flatMap((t) => (isObj(t) && typeof t.label === "string" ? [{ label: t.label, days: typeof t.days === "number" && t.days > 0 ? t.days : null }] : [])) : []);

const tabsOf = (v: Json | undefined): Tab[] => (Array.isArray(v) ? v.flatMap((t) => (isObj(t) && typeof t.label === "string" ? [{ label: t.label, why: texts(t.why), list: typeof t.list === "string" ? t.list : null }] : [])) : []);

const wordsOf = (v: Json | undefined): Record<string, string> => (isObj(v) ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === "string")) : {});

const WORDS: Record<string, string> = {
  reply: "replied to your post",
  quote: "quoted your post",
  liked: "liked your post",
  reaction: "reacted to your message",
  going: "answered your event",
  follow: "followed you",
  invited: "added you",
  asked: "asked to join",
  approved: "wants to be friends",
  mention: "mentioned you",
  "mention/role": "mentioned a role you have",
  "mention/everyone": "mentioned everyone",
  call: "mentioned everyone here",
  in: "posted",
};

export const notificationsOptions = options({
  title: opt.text("Notifications"),
  /** Everything there's a notice of, or only what happens to posts and people, for a site that shows no places people share. */
  of: opt.choice(["everything", "posts"] as const, "everything"),
  /** Each `{ label, why }`, the reasons whose rows it shows (`*` for all), or `{ label, list }`. What was said is there once, for the first of the reasons it's there for. */
  tabs: opt.json<Tab[]>([{ label: "All", why: ["*"], list: null }, { label: "Mentions", why: ["mention"], list: null }], tabsOf),
  /** What each reason is called; `mention` stands for those under it that have no words of their own. */
  words: opt.json(WORDS, (v) => ({ ...WORDS, ...wordsOf(v) })),
  /** Reasons whose rows about the same thing are drawn as one. */
  grouped: opt.texts(["liked", "reaction", "follow"]),
  /** Reasons drawn with what was said in full, not as a line. */
  shown: opt.texts(["reply", "quote", "mention", "call", "in"]),
  /** The icon of each reason: one of `liked`, `comment`, `profile`, `repost`, `quote`, `notifications`, `upvote`. */
  icons: opt.json({ liked: "liked", reply: "comment", follow: "profile", approved: "profile", quote: "quote", in: "comment" }, wordsOf),
  empty: opt.text("Nothing yet. When someone replies, mentions or follows you, it shows here."),
  /** Headings by age, newest first; none draws one list. */
  sections: opt.json<Section[]>([], sectionsOf),
  /** Lists other parts bring drawn above the rows of every tab, by name; one nothing brings is left out. */
  above: opt.texts([]),
  /** Reasons whose rows carry the button following whoever it was ("Follow back"). */
  follow: opt.texts([]),
  /** The first picture of what a row is about, at its end. */
  pictures: opt.bool(false),
});

export type NotificationsOptions = ReturnType<typeof notificationsOptions.decode>;

export interface NotificationsNeeds {
  /** Newest first. */
  notices: () => readonly Notice[];
  ready: () => boolean;
  /** What was said, where it's drawn in full. */
  item: (id: Key) => Row | null;
  /** When the viewer last looked, in ms. */
  seen: { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  who: (id: Key) => Shown;
  drawItem: (row: Row, depth: number) => JSX.Element;
  /** Where something is shown, once that's found; null where it isn't anywhere the viewer can go. */
  linkTo: (thing: Key) => () => string | null;
  /** A person's page, where the site has one. */
  person: (id: Key) => string | null;
  /** A list another part draws, by the name a tab gives it; null where nothing brings it. */
  lists: (name: string) => (() => JSX.Element) | null;
  /** The site's button following a person, where it follows people. */
  follow: ((who: Key) => JSX.Element) | null;
  /** Where the first picture of something is served, if it has one. */
  picture: (thing: Key) => string | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

const DAY = 86_400_000;

/** Whether one of `reasons` names `why`, or what it's a kind of. */
const among = (why: Why, reasons: readonly string[]): boolean => reasons.some((r) => r === "*" || why === r || why.startsWith(`${r}/`));

/** The entry of `by` for `why`, or for what it's a kind of. */
const entryOf = (by: Readonly<Record<string, string>>, why: Why): string | undefined => by[why] ?? by[why.split("/")[0] ?? ""];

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

/** The notices a tab shows: of what somebody said, only that of the first of the tab's reasons. */
export function under(why: readonly Why[], list: readonly Notice[]): Notice[] {
  const first = new Map<Key, number>();
  const rank = (x: Notice): number => why.findIndex((w) => among(x.why, [w]));
  for (const x of list) if (x.item !== null && rank(x) >= 0) first.set(x.item, Math.min(first.get(x.item) ?? Infinity, rank(x)));
  return list.filter((x) => rank(x) >= 0 && (x.item === null || first.get(x.item) === rank(x)));
}

/** Notices as rows: those of a grouped reason about the same thing become one row, newest first. */
export function rowsOf(o: Pick<NotificationsOptions, "grouped">, list: readonly Notice[]): { key: string; notices: Notice[] }[] {
  const rows = new Map<string, { key: string; notices: Notice[] }>();
  for (const x of list) {
    const key = among(x.why, o.grouped) ? `${x.about} ${x.why}` : `${x.item ?? x.about} ${x.why} ${x.by ?? ""} ${x.item === null ? String(x.at) : ""}`;
    const row = rows.get(key);
    if (row === undefined) rows.set(key, { key, notices: [x] });
    else row.notices.push(x);
  }
  return [...rows.values()];
}

const same = (a: readonly Notice[], b: readonly Notice[]): boolean => a.length === b.length && a.every((x, i) => x.at === b[i]?.at && x.text === b[i].text);

/** How many notices came after `seen` (ms). */
export const unseen = (list: readonly Notice[], seen: Json | undefined): number => list.filter((x) => x.at > (typeof seen === "number" ? seen : 0)).length;

export function notifications(o: NotificationsOptions, n: NotificationsNeeds) {
  return { draw: () => <Notifications o={o} n={n} /> };
}

function Notifications(props: { o: NotificationsOptions; n: NotificationsNeeds }) {
  const { o, n } = props;
  const tabs = o.tabs.filter((t) => t.list === null || n.lists(t.list) !== null);
  const [tab, setTab] = createSignal(0);
  const listOf = createMemo(() => {
    const name = tabs[tab()]?.list;
    return name == null ? null : n.lists(name);
  });
  const marking = useFailure();
  const lastSeen = (): number => {
    const s = n.seen.get();
    return typeof s === "number" ? s : 0;
  };
  // What was unseen when the list was opened stays marked while it's open.
  const opened = untrack(lastSeen);
  createEffect(() => {
    const newest = n.notices()[0]?.at ?? 0;
    if (newest > untrack(lastSeen)) void marking.attempt(n.seen.set(newest));
  });
  // The same row for as long as it's made of the same notices, so what draws it stays.
  const rows = createMemo<ReturnType<typeof rowsOf>>((was) => {
    const why = tabs[tab()]?.why ?? ["*"];
    const held = new Map(was.map((r) => [r.key, r]));
    return rowsOf(o, under(why, n.notices())).map((r) => {
      const h = held.get(r.key);
      return h !== undefined && same(h.notices, r.notices) ? h : r;
    });
  }, []);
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
      <For each={o.above.flatMap((name) => n.lists(name) ?? [])}>{(draw) => draw()}</For>
      <Show when={listOf()} keyed fallback={
        <Show when={n.ready()} fallback={<span class="loading" />}>
          <Show when={rows().length > 0} fallback={<p class="empty notifications-empty">{o.empty}</p>}>
            <Show when={o.sections.length > 0} fallback={<Rows o={o} n={n} rows={rows()} opened={opened} />}>
              <For each={sectioned(o.sections, rows(), Date.now())}>
                {(s) => (
                  <section class="notifications-section" aria-label={s.label ?? undefined}>
                    <h3 class="notifications-section-title">{s.label}</h3>
                    <Rows o={o} n={n} rows={s.rows} opened={opened} />
                  </section>
                )}
              </For>
            </Show>
          </Show>
        </Show>
      }>
        {(draw) => draw()}
      </Show>
      <Failed reason={marking.failed()} />
    </section>
  );
}

function Rows(props: { o: NotificationsOptions; n: NotificationsNeeds; rows: readonly { key: string; notices: Notice[] }[]; opened: number }) {
  const { o, n } = props;
  return (
    <ol class="notifications-list">
      <For each={props.rows}>
        {(row) => {
          const [first] = row.notices;
          if (first === undefined) return null;
          const { item } = first;
          const full = item !== null && among(first.why, o.shown);
          return (
            <li class="notification" data-unseen={first.at > props.opened ? "" : undefined} data-cause={first.why} data-full={full ? "" : undefined}>
              <Show when={full ? n.item(item) : null} fallback={<Line o={o} n={n} row={row.notices} first={first} />}>
                {(said) => (
                  <>
                    <p class="notification-context"><ReasonIcon n={n} meaning={entryOf(o.icons, first.why)} /> <span>{nameOf(n, first.by)} {entryOf(o.words, first.why)}</span></p>
                    {n.drawItem(said(), 0)}
                  </>
                )}
              </Show>
            </li>
          );
        }}
      </For>
    </ol>
  );
}

const nameOf = (n: NotificationsNeeds, id: Key | null | undefined): string => (id == null ? "Someone" : n.who(id).name);

/** A notice drawn as a line: who, what they did, when, and what it was about. A follow leads to whoever followed. */
function Line(props: { o: NotificationsOptions; n: NotificationsNeeds; row: readonly Notice[]; first: Notice }) {
  const { n, first } = props;
  const people = [...new Set(props.row.flatMap((x) => (x.by === null ? [] : [x.by])))];
  const person = first.why === "follow" || first.why === "approved";
  const href = person ? () => (first.by === null ? null : n.person(first.by)) : n.linkTo(first.item ?? first.about);
  const followed = among(first.why, props.o.follow) && people.length === 1 ? first.by : null;
  const picture = () => (props.o.pictures && !person ? n.picture(first.about) : null);
  const name = (id: Key | undefined) => <strong class="notification-who">{nameOf(n, id)}</strong>;
  const line = () => (
    <a class="notification-line" href={href() ?? undefined}>
      <span class="notification-icon"><ReasonIcon n={n} meaning={entryOf(props.o.icons, first.why)} /></span>
      <span class="notification-avatars">
        <For each={people.slice(0, 6)}>{(by) => <Avatar id={by} name={n.who(by).name} size={32} src={n.who(by).picture} />}</For>
      </span>
      <span class="notification-text">
        {name(people[0])}
        <Show when={people.length === 2}> and {name(people[1])}</Show>
        <Show when={people.length > 2}> and {people.length - 1} others</Show> {entryOf(props.o.words, first.why)}
        <time class="notification-time" datetime={new Date(first.at).toISOString()}>
          {timeAgo(first.at)}
        </time>
      </span>
      <Show when={!person && first.text !== ""}><span class="notification-about">{first.text}</span></Show>
      <Show when={picture()}>{(src) => <img class="notification-picture" src={src()} alt="" loading="lazy" />}</Show>
    </a>
  );
  return (
    <>
      {line()}
      <Show when={followed}>{(by) => <span class="notification-follow">{n.follow?.(by())}</span>}</Show>
    </>
  );
}

/** A reason's icon by meaning; each meaning is named here as written, so the icon build ships it. */
function ReasonIcon(props: { n: NotificationsNeeds; meaning: string | undefined }) {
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
