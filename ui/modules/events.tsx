/**
 * A space's scheduled events. In the layout: a button saying how many are coming that opens their
 * list (Discord's), or a card listing them (a community's side card), and making one in steps (where,
 * what and when, a preview). Each event opens on a page of its own, with who gave each answer. Inside
 * items: the events a message shares, each drawn as its card.
 *
 * Whether an event is coming, starting soon, live or over, and which time a repeating event is at
 * next, is worked out from its times and its rule by whoever looks; nothing changes it when the time
 * comes. Canceled ones are left out of every list.
 */
import { createSignal, For, Match, onCleanup, Show, Switch, type JSX } from "solid-js";
import type { Item, Json, Key, Row } from "../../client/index.ts";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options, type Obj } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import { called, count, mine, parts, picturedBy, words } from "../item.ts";
import { occurrenceOf, readRule, REPEATS, ruleOf, ruleWords, writeRule, type RepeatChoice, type Rule } from "../repeats.ts";

/** One answer a person can give: the word the server keeps it by, and what it's called. */
export interface Answer {
  value: string;
  label: string;
  icon: string;
}

const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function decodeAnswers(raw: Json | undefined): Answer[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((a) => (isObj(a) && typeof a.value === "string" && typeof a.label === "string" ? [{ value: a.value, label: a.label, icon: typeof a.icon === "string" ? a.icon : "check" }] : []));
}

export const eventsOptions = options({
  /** The answers offered, the first counted on each card; choosing one's own answer again takes it back. */
  answers: opt.json([{ value: "yes", label: "Interested", icon: "notifications" }], decodeAnswers),
  /** Where the list is: a button opening it over the page, or a card in place. */
  surface: opt.choice(["button", "card"] as const, "button"),
  /** The card's heading. */
  title: opt.text("Upcoming events"),
  /** The button opening the list, for one event and for more; `{n}` is how many are coming or live. */
  label: opt.texts(["{n} Event", "{n} Events"]),
  /** The button while none are coming. */
  none: opt.text("Events"),
  /** Making one; empty, no way to. */
  create: opt.text("Create Event"),
  /** How many minutes before its start an event is starting soon. */
  soon: opt.int(60),
  soonWords: opt.text("Starting soon"),
  live: opt.text("Live now"),
  ended: opt.text("Ended"),
  share: opt.text("Copy Event Link"),
  /** Sharing into one of the space's channels; `{name}` is the channel. Empty, no sharing into them. */
  shareTo: opt.text("Share to #{name}"),
  info: opt.text("Event Info"),
  cancel: opt.text("Cancel Event"),
  empty: opt.text("No upcoming events. Create one to get people together."),
  /** The repeats offered when making one; none, no repeat field. */
  repeats: opt.choices(REPEATS, ["once", "weekly", "biweekly", "monthly", "yearly", "weekdays"]),
});

export type EventsOptions = ReturnType<typeof eventsOptions.decode>;
/** Where an event is held: one of the space's channels, or somewhere said in words. */
export type Where = { channel: Key } | { place: string };

export interface Happening {
  name: string;
  description: string;
  /** In ms: the time it's at now or next. */
  start: number;
  end: number;
  where: Where | null;
  /** Where its cover is served. */
  cover: string | null;
  rule: Rule | null;
  by: Key | null;
  canceled: boolean;
}

/** How long an event that doesn't say when it ends is taken to go on, in ms. */
const UNSAID = 60 * 60_000;

/** The event a thing is, as it stands at `now`; null where it isn't one. */
export function eventOf(item: Item | undefined, now: number, pictureOf: (thing: Key) => string): Happening | null {
  const e = item?.is?.event;
  if (e === undefined || typeof e.starts !== "string") return null;
  const start = Date.parse(e.starts);
  const end = typeof e.ends === "string" ? Date.parse(e.ends) : start + UNSAID;
  const rule = typeof e.repeats === "string" ? readRule(e.repeats) : null;
  const cover = picturedBy(item, "cover");
  return {
    name: called(item),
    description: words(item),
    ...occurrenceOf({ start, end, rule, last: typeof e.last === "string" ? Date.parse(e.last) : null, zone: typeof e.zone === "string" ? e.zone : here() }, now),
    where: typeof e.place_in === "string" ? { channel: e.place_in } : typeof e.place_name === "string" ? { place: e.place_name } : null,
    cover: cover === null ? null : pictureOf(cover),
    rule,
    by: item?.author ?? null,
    canceled: e.canceled === true,
  };
}

/** The viewer's own time zone. */
const here = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

export type Stage = "coming" | "soon" | "live" | "ended";

export function stageOf(e: Pick<Happening, "start" | "end">, now: number, soonMinutes: number): Stage {
  if (now >= e.end) return "ended";
  if (now >= e.start) return "live";
  return e.start - now <= soonMinutes * 60_000 ? "soon" : "coming";
}

/** What's asked for to make one. */
export interface Making {
  name: string;
  description: string;
  start: number;
  end: number;
  where: Where;
  repeats: string | null;
  /** The zone its times of day are in. */
  zone: string;
  cover: File | null;
}

export interface EventsNeeds {
  /** The space's events, those that are over left out once they're long past. */
  events: () => readonly { thing: Key; item?: Item }[];
  /** The space's channels, which an event can be held in and shared into. */
  channels: () => readonly { id: Key; name: string }[];
  /** Makes one in the space. */
  make: (e: Making) => Promise<Answered>;
  cancel: (event: Key) => Promise<Answered>;
  /** Gives an answer, or with null takes it back. */
  answer: (event: Key, value: string | null) => Promise<Answered>;
  share: (event: Key, into: Key) => Promise<Answered>;
  /** Who gave an answer, kept up to date while it's drawn. */
  answered: (event: Key) => () => readonly { id: Key; name: string; value: string }[];
  /** Where a picture is served. */
  picture: (thing: Key) => string;
  nameOf: (person: Key) => string;
  /** A link to the space's events, to share. */
  link: () => string;
  me: Key;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** An event as it's drawn: how it stands, and the row it's from. */
interface Drawn {
  e: Happening;
  t: { thing: Key; item?: Item };
}

export function events(o: EventsOptions, n: EventsNeeds) {
  return {
    draw: () => <Events o={o} n={n} />,
    item: (row: Row) => <For each={parts(row.item).filter((p) => p.item?.is?.event !== undefined)}>{(p) => <SharedEvent o={o} n={n} t={p} />}</For>,
  };
}

function createNow(every: number): () => number {
  const [now, setNow] = createSignal(Date.now());
  const t = setInterval(() => { setNow(Date.now()); }, every);
  onCleanup(() => { clearInterval(t); });
  return now;
}

const when = (at: number) => new Date(at).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function Events(props: { o: EventsOptions; n: EventsNeeds }) {
  const { o, n } = props;
  const now = createNow(30_000);
  const list = () =>
    n.events()
      .flatMap((t): Drawn[] => {
        const e = eventOf(t.item, now(), n.picture);
        return e === null || e.canceled ? [] : [{ e, t }];
      })
      .sort((a, b) => Number(stageOf(a.e, now(), o.soon) === "ended") - Number(stageOf(b.e, now(), o.soon) === "ended") || a.e.start - b.e.start);
  const coming = () => list().filter((x) => stageOf(x.e, now(), o.soon) !== "ended");
  const [open, setOpen] = createSignal(false);
  const [making, setMaking] = createSignal(false);
  const [detail, setDetail] = createSignal<{ id: string; tab: number } | null>(null);
  const label = () => (coming().length === 0 ? o.none : (o.label[coming().length === 1 ? 0 : 1] ?? o.none).replace("{n}", String(coming().length)));
  const opened = () => {
    const d = detail();
    const x = d === null ? undefined : list().find((l) => l.t.thing === d.id);
    return x === undefined || d === null ? null : { ...x, tab: d.tab };
  };
  const show = (id: string, tab = 0) => { setDetail({ id, tab }); };
  return (
    <div class="events" data-surface={o.surface}>
      <Switch>
        <Match when={o.surface === "card"}>
          <section class="events-card card" aria-label={o.title}>
            <h2 class="card-title">{o.title}</h2>
            <ul class="events-upcoming">
              <For each={coming()} fallback={<li class="empty">{o.empty}</li>}>
                {(x) => (
                  <li class="events-upcoming-item" data-id={x.t.thing}>
                    <button type="button" class="events-upcoming-open" onClick={() => { show(x.t.thing); }}>
                      <span class="events-upcoming-name">{x.e.name}</span>
                      <time class="events-upcoming-when" datetime={new Date(x.e.start).toISOString()}>{when(x.e.start)}</time>
                      <span class="events-upcoming-where">{placeName(n, x.e.where)}</span>
                    </button>
                  </li>
                )}
              </For>
            </ul>
            <Show when={o.create !== ""}>
              <button type="button" class="events-create" onClick={() => { setMaking(true); }}>
                {o.create}
              </button>
            </Show>
          </section>
        </Match>
        <Match when={o.surface === "button"}>
          <button type="button" class="events-open" aria-haspopup="dialog" onClick={() => { setOpen(true); }}>
            {n.icon("calendar")} <span class="events-count">{label()}</span>
          </button>
        </Match>
      </Switch>
      <Show when={open() && !making() && detail() === null}>
        <Modal label={label()} class="events-list" onClose={() => { setOpen(false); }}>
          <header class="events-head">
            {n.icon("calendar")}
            <h2 class="events-title">{label()}</h2>
            <Show when={o.create !== ""}>
              <button type="button" class="events-create" onClick={() => { setMaking(true); }}>
                {o.create}
              </button>
            </Show>
            <button type="button" class="close" onClick={() => { setOpen(false); }}>
              {n.icon("close", "Close")}
            </button>
          </header>
          <ul class="events-cards">
            <For each={list()} fallback={<li class="empty">{o.empty}</li>}>
              {(x) => (
                <li>
                  <EventCard o={o} n={n} e={x.e} t={x.t} now={now()} show={show} />
                </li>
              )}
            </For>
          </ul>
        </Modal>
      </Show>
      <Show when={opened()}>
        {(x) => <EventPage o={o} n={n} e={x().e} t={x().t} now={now()} tab={x().tab} onClose={() => { setDetail(null); }} />}
      </Show>
      <Show when={making()}>
        <MakeEvent o={o} n={n} now={now()} onClose={() => { setMaking(false); }} />
      </Show>
    </div>
  );
}

/** An event a message shares. */
function SharedEvent(props: { o: EventsOptions; n: EventsNeeds; t: Drawn["t"] }) {
  const now = createNow(30_000);
  const [open, setOpen] = createSignal(false);
  return (
    <div class="event-shared">
      <Show when={eventOf(props.t.item, now(), props.n.picture)}>
        {(e) => (
          <Show when={!e().canceled} fallback={<p class="closed">This event was canceled.</p>}>
            <EventCard o={props.o} n={props.n} e={e()} t={props.t} now={now()} show={() => { setOpen(true); }} />
            <Show when={open()}>
              <EventPage o={props.o} n={props.n} e={e()} t={props.t} now={now()} tab={0} onClose={() => { setOpen(false); }} />
            </Show>
          </Show>
        )}
      </Show>
    </div>
  );
}

function placeName(n: EventsNeeds, where: Where | null): string {
  if (where === null) return "Not said yet";
  return "place" in where ? where.place : (n.channels().find((p) => p.id === where.channel)?.name ?? "a channel");
}

const countOf = (t: Drawn["t"], a: Answer | undefined) => (a === undefined ? 0 : count(t.item, `going ${a.value}`));

/** The answers as buttons, the viewer's own pressed; pressing it again takes it back. */
function Answers(props: { o: EventsOptions; n: EventsNeeds; t: Drawn["t"] }) {
  const answering = useFailure();
  const mineNow = () => mine(props.t.item, "going")[0]?.answer;
  return (
    <span class="event-answers" role="group" aria-label="Your answer">
      <For each={props.o.answers}>
        {(a) => (
          <button type="button" class="event-answer" data-answer={a.value} aria-pressed={mineNow() === a.value} onClick={() => void answering.attempt(props.n.answer(props.t.thing, mineNow() === a.value ? null : a.value))}>
            {props.n.icon(a.icon)} {a.label}
          </button>
        )}
      </For>
      <Failed reason={answering.failed()} />
    </span>
  );
}

/** Copying the event's link, and sharing it into one of the space's channels as a message. */
function Share(props: { o: EventsOptions; n: EventsNeeds; id: Key }) {
  const { o, n } = props;
  const [open, setOpen] = createSignal(false);
  const [said, setSaid] = createSignal<string | null>(null);
  const sharing = useFailure();
  const places = () => (o.shareTo === "" ? [] : n.channels());
  const copy = () => {
    const link = n.link();
    setOpen(false);
    void navigator.clipboard.writeText(link).then(
      () => { setSaid("Copied!"); },
      () => { setSaid(link); },
    );
  };
  const shareTo = async (place: { id: Key; name: string }) => {
    setOpen(false);
    const out = await sharing.attempt(n.share(props.id, place.id));
    if (out.ok) setSaid(`Shared to #${place.name}`);
  };
  return (
    <span class="event-share">
      <button type="button" class="event-share-open" aria-expanded={open()} aria-label="Share" onClick={() => { setOpen(!open()); }}>
        {n.icon("share")}
      </button>
      <Show when={open()}>
        <ul class="event-share-menu" role="menu">
          <li role="none">
            <button type="button" role="menuitem" class="event-share-copy" onClick={copy}>
              {n.icon("link")} {o.share}
            </button>
          </li>
          <For each={places()}>
            {(p) => (
              <li role="none">
                <button type="button" role="menuitem" class="event-share-to" data-place={p.id} onClick={() => void shareTo(p)}>
                  {n.icon("hash")} {o.shareTo.replace("{name}", p.name)}
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show when={said()}>{(c) => <span class="event-copied" role="status">{c()}</span>}</Show>
      <Failed reason={sharing.failed()} />
    </span>
  );
}

function When(props: { o: EventsOptions; n: EventsNeeds; e: Happening; now: number }) {
  const stage = () => stageOf(props.e, props.now, props.o.soon);
  return (
    <span class="event-when" data-stage={stage()}>
      <Show when={stage() === "coming"} fallback={<span class="event-stage">{stage() === "soon" ? props.o.soonWords : stage() === "live" ? props.o.live : props.o.ended}</span>}>
        {props.n.icon("calendar")} <time datetime={new Date(props.e.start).toISOString()}>{when(props.e.start)}</time>
      </Show>
      <Show when={props.e.rule}>{(r) => <span class="event-repeats">{ruleWords(r())}</span>}</Show>
    </span>
  );
}

/** One event as a card; `t` absent, a preview of one being made, with nothing to press. */
function EventCard(props: { o: EventsOptions; n: EventsNeeds; e: Happening; t?: Drawn["t"]; now: number; show?: (id: Key, tab?: number) => void }) {
  const { o, n } = props;
  const stage = () => stageOf(props.e, props.now, o.soon);
  const first = () => o.answers[0];
  const count = () => (props.t === undefined ? 0 : countOf(props.t, first()));
  return (
    <article class="event-card" data-stage={stage()} data-id={props.t?.thing}>
      <Show when={props.e.cover}>{(src) => <img class="event-cover" src={src()} alt="" />}</Show>
      <div class="event-top">
        <When o={o} n={n} e={props.e} now={props.now} />
        <Show when={first()}>
          {(a) => (
            <button type="button" class="event-interested-count" disabled={props.t === undefined} aria-label={`${String(count())} ${a().label.toLowerCase()}`} onClick={() => { if (props.t !== undefined) props.show?.(props.t.thing, 1); }}>
              {n.icon("members")} {count()}
            </button>
          )}
        </Show>
      </div>
      <h3 class="event-name">
        <Show when={props.t !== undefined && props.show !== undefined} fallback={props.e.name}>
          <button type="button" class="event-name-open" onClick={() => { if (props.t !== undefined) props.show?.(props.t.thing); }}>
            {props.e.name}
          </button>
        </Show>
      </h3>
      <Show when={props.e.description !== ""}>
        <p class="event-description">{props.e.description}</p>
      </Show>
      <div class="event-foot">
        <span class="event-where">
          {props.e.where !== null && "channel" in props.e.where ? n.icon("hash") : n.icon("location")} {placeName(n, props.e.where)}
        </span>
        <Show when={props.t}>
          {(t) => (
            <span class="event-actions">
              <Share o={o} n={n} id={t().thing} />
              <Show when={stage() !== "ended"}>
                <Answers o={o} n={n} t={t()} />
              </Show>
            </span>
          )}
        </Show>
      </div>
    </article>
  );
}

/** An event's own page: what it is, when (and how it repeats), where, who made it, and who gave each answer. */
function EventPage(props: { o: EventsOptions; n: EventsNeeds; e: Happening; t: Drawn["t"]; now: number; tab: number; onClose: () => void }) {
  const { o, n } = props;
  const [tab, setTab] = createSignal(Math.min(props.tab, o.answers.length));
  const answered = n.answered(props.t.thing);
  const who = (a: Answer) => answered().filter((v) => v.value === a.value);
  const cancelling = useFailure();
  return (
    <Modal label={props.e.name} class="event-page" onClose={props.onClose}>
      <Show when={props.e.cover}>{(src) => <img class="event-cover" src={src()} alt="" />}</Show>
      <header class="event-page-head">
        <When o={o} n={n} e={props.e} now={props.now} />
        <h2 class="event-page-name">{props.e.name}</h2>
        <button type="button" class="close" onClick={props.onClose}>
          {n.icon("close", "Close")}
        </button>
      </header>
      <div class="event-tabs" role="tablist">
        <button type="button" role="tab" class="event-tab" aria-selected={tab() === 0} onClick={() => setTab(0)}>
          {o.info}
        </button>
        <For each={o.answers}>
          {(a, i) => (
            <button type="button" role="tab" class="event-tab" data-answer={a.value} aria-selected={tab() === i() + 1} onClick={() => setTab(i() + 1)}>
              {countOf(props.t, a)} {a.label}
            </button>
          )}
        </For>
      </div>
      <div class="event-tabpanel" role="tabpanel">
        <Show
          when={tab() === 0}
          fallback={
            <ul class="event-who-list">
              <For each={(() => { const a = o.answers[tab() - 1]; return a === undefined ? [] : who(a); })()} fallback={<li class="empty">No one yet.</li>}>
                {(v) => <li class="event-who-person">{v.name}</li>}
              </For>
            </ul>
          }
        >
          <dl class="event-info">
            <dt>{n.icon("location")} Where</dt>
            <dd class="event-info-where">{placeName(n, props.e.where)}</dd>
            <Show when={props.e.by}>
              {(b) => (
                <>
                  <dt>{n.icon("profile")} Created by</dt>
                  <dd class="event-info-by">{n.nameOf(b())}</dd>
                </>
              )}
            </Show>
          </dl>
          <Show when={props.e.description !== ""}>
            <p class="event-description">{props.e.description}</p>
          </Show>
        </Show>
      </div>
      <footer class="event-page-foot">
        <Show when={props.e.by === n.me}>
          <button type="button" class="event-cancel" onClick={() => void cancelling.attempt(n.cancel(props.t.thing)).then((out) => { if (out.ok) props.onClose(); })}>
            {o.cancel}
          </button>
        </Show>
        <Failed reason={cancelling.failed()} />
        <Share o={o} n={n} id={props.t.thing} />
        <Show when={stageOf(props.e, props.now, o.soon) !== "ended"}>
          <Answers o={o} n={n} t={props.t} />
        </Show>
      </footer>
    </Modal>
  );
}

/** A date and a time of day in local time, as the date and time fields write them, to ms since the epoch; NaN where either is empty. */
const at = (date: string, time: string): number => (date === "" || time === "" ? NaN : new Date(`${date}T${time}`).getTime());
const dateOf = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getFullYear())}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const timeOf = (ms: number) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** Making an event in three steps, as Discord's: where, what and when, a preview. */
function MakeEvent(props: { o: EventsOptions; n: EventsNeeds; now: number; onClose: () => void }) {
  const { o, n } = props;
  const places = () => n.channels();
  const [step, setStep] = createSignal(0);
  const [inChannel, setInChannel] = createSignal(false);
  const [channel, setChannel] = createSignal(places()[0]?.id ?? "");
  const [place, setPlace] = createSignal("");
  const hour = 60 * 60_000;
  const first = Math.ceil(props.now / hour) * hour + hour;
  const [name, setName] = createSignal("");
  const [startDate, setStartDate] = createSignal(dateOf(first));
  const [startTime, setStartTime] = createSignal(timeOf(first));
  const [endDate, setEndDate] = createSignal(dateOf(first + 2 * hour));
  const [endTime, setEndTime] = createSignal(timeOf(first + 2 * hour));
  const [repeat, setRepeat] = createSignal<RepeatChoice>("once");
  const [description, setDescription] = createSignal("");
  const [file, setFile] = createSignal<File | null>(null);
  const [preview, setPreview] = createSignal<string | null>(null);
  onCleanup(() => {
    const p = preview();
    if (p !== null) URL.revokeObjectURL(p);
  });
  const making = useFailure();
  const where = (): Where => (inChannel() ? { channel: channel() } : { place: place().trim() });
  const start = () => at(startDate(), startTime());
  const end = () => at(endDate(), endTime());
  const rule = () => (Number.isNaN(start()) ? null : ruleOf(repeat(), start(), here()));
  const whereProblem = () => (inChannel() ? (channel() === "" ? "Choose a channel." : null) : place().trim() === "" ? "Say where it is." : null);
  const whatProblem = () => {
    if (name().trim() === "") return "Give it a topic.";
    if (Number.isNaN(start())) return "Choose when it starts.";
    if (Number.isNaN(end())) return "Choose when it ends.";
    if (end() <= start()) return "It has to end after it starts.";
    return null;
  };
  const happening = (): Happening => ({ name: name().trim(), description: description().trim(), start: start(), end: end(), where: where(), cover: preview(), rule: rule(), by: null, canceled: false });
  const choiceWords = (c: RepeatChoice) => {
    if (c === "once") return "Does not repeat";
    const r = Number.isNaN(start()) ? null : ruleOf(c, start(), here());
    return r === null ? c : ruleWords(r);
  };
  const create = async () => {
    const r = rule();
    const out = await making.attempt(n.make({ name: name().trim(), description: description().trim(), start: start(), end: end(), where: where(), repeats: r === null ? null : writeRule(r), zone: here(), cover: file() }));
    if (out.ok) props.onClose();
  };
  const titles = ["Where is your event?", "What's your event about?", "Here's a preview of your event."];
  const blurbs = ["So no one gets lost on where to go.", "Fill out the details of your event.", ""];
  return (
    <Modal label={o.create} class="event-make" onClose={props.onClose}>
      <ol class="event-steps" aria-label="Steps">
        <For each={["Location", "Event Info", "Review"]}>{(s, i) => <li data-state={i() < step() ? "done" : i() === step() ? "current" : undefined}>{s}</li>}</For>
      </ol>
      <header class="event-make-head">
        <h2 class="event-make-title">{titles[step()]}</h2>
        <Show when={blurbs[step()]}>{(b) => <p class="event-make-blurb">{b()}</p>}</Show>
      </header>
      <div class="event-make-body">
        <Show when={step() === 0}>
          <div class="event-where-choices" role="radiogroup" aria-label="Where">
            <Show when={places().length > 0}>
              <label class="event-where-choice" data-checked={inChannel() ? "" : undefined}>
                <input type="radio" name="event-where" checked={inChannel()} onChange={() => { setInChannel(true); }} />
                {n.icon("hash")}
                <span class="event-where-words">
                  <b>Channel</b>
                  <span>Meet in one of this server's channels.</span>
                </span>
              </label>
            </Show>
            <label class="event-where-choice" data-checked={inChannel() ? undefined : ""}>
              <input type="radio" name="event-where" checked={!inChannel()} onChange={() => { setInChannel(false); }} />
              {n.icon("location")}
              <span class="event-where-words">
                <b>Somewhere Else</b>
                <span>Text channel, external link or in-person location.</span>
              </span>
            </label>
          </div>
          <Show
            when={inChannel()}
            fallback={
              <label class="event-field">
                <span class="event-field-label">Enter a location</span>
                <input value={place()} placeholder="Add a location, link or something." onInput={(e) => { setPlace(e.currentTarget.value); }} />
              </label>
            }
          >
            <label class="event-field">
              <span class="event-field-label">Select a channel</span>
              <select value={channel()} onChange={(e) => { setChannel(e.currentTarget.value); }}>
                <For each={places()}>{(p) => <option value={p.id}>#{p.name}</option>}</For>
              </select>
            </label>
          </Show>
        </Show>
        <Show when={step() === 1}>
          <label class="event-field">
            <span class="event-field-label">Event Topic</span>
            <input class="event-name-input" value={name()} maxLength={100} placeholder="What's your event?" onInput={(e) => { setName(e.currentTarget.value); }} />
          </label>
          <div class="event-field-row">
            <label class="event-field">
              <span class="event-field-label">Start Date</span>
              <input type="date" value={startDate()} onInput={(e) => { setStartDate(e.currentTarget.value); }} />
            </label>
            <label class="event-field">
              <span class="event-field-label">Start Time</span>
              <input type="time" value={startTime()} onInput={(e) => { setStartTime(e.currentTarget.value); }} />
            </label>
          </div>
          <div class="event-field-row">
            <label class="event-field">
              <span class="event-field-label">End Date</span>
              <input type="date" value={endDate()} onInput={(e) => { setEndDate(e.currentTarget.value); }} />
            </label>
            <label class="event-field">
              <span class="event-field-label">End Time</span>
              <input type="time" value={endTime()} onInput={(e) => { setEndTime(e.currentTarget.value); }} />
            </label>
          </div>
          <Show when={o.repeats.length > 0}>
            <label class="event-field">
              <span class="event-field-label">Event Frequency</span>
              <select class="event-repeat" value={repeat()} onChange={(e) => { setRepeat(REPEATS.find((r) => r === e.currentTarget.value) ?? "once"); }}>
                <For each={o.repeats}>{(c) => <option value={c}>{choiceWords(c)}</option>}</For>
              </select>
            </label>
          </Show>
          <label class="event-field">
            <span class="event-field-label">Description</span>
            <textarea value={description()} maxLength={1000} placeholder="Tell people a little more about your event." onInput={(e) => { setDescription(e.currentTarget.value); }} />
          </label>
          <label class="event-field event-cover-choose">
            <span class="event-field-label">Cover Image</span>
            <span class="event-cover-button">{file()?.name ?? "Upload Cover Image"}</span>
            <input
              type="file"
              accept="image/*"
              class="event-cover-input"
              onChange={(e) => {
                const f = e.currentTarget.files?.[0] ?? null;
                const was = preview();
                if (was !== null) URL.revokeObjectURL(was);
                setFile(f);
                setPreview(f === null ? null : URL.createObjectURL(f));
              }}
            />
          </label>
        </Show>
        <Show when={step() === 2}>
          <EventCard o={o} n={n} e={happening()} now={props.now} />
        </Show>
      </div>
      <Failed reason={making.failed()} />
      <footer class="event-make-foot">
        <button type="button" class="event-make-back" onClick={() => { if (step() === 0) props.onClose(); else setStep(step() - 1); }}>
          {step() === 0 ? "Cancel" : "Back"}
        </button>
        <Show
          when={step() === 2}
          fallback={
            <button type="button" class="event-make-next" disabled={(step() === 0 ? whereProblem() : whatProblem()) !== null} title={(step() === 0 ? whereProblem() : whatProblem()) ?? undefined} onClick={() => { setStep(step() + 1); }}>
              Next
            </button>
          }
        >
          <button type="button" class="event-make-create" onClick={() => void create()}>
            {o.create}
          </button>
        </Show>
      </footer>
    </Modal>
  );
}
