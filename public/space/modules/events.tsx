/**
 * A space's scheduled events. In the layout: a button saying how many are coming that opens their
 * list (Discord's), or a card listing them (a community's side card), and making one in steps (where,
 * what and when, a preview). Each event opens on a page of its own, with who gave each answer. Inside
 * items: an event a message shares (relates to by the options' `shared`), drawn as its card.
 *
 * An event is a thing of the options' `kind` born in the space, so the space's readers have it; this
 * module decodes it and nothing else does. A person's answer (Interested; Going, Maybe, Can't go) is a
 * mark in the event, each person's latest counted once. Whether an event is coming, starting soon, live
 * or over, and which time a repeating event is at next, is worked out from its times and its repeat
 * rule by whoever looks; nothing changes it when the time comes, and nobody is reminded or told it
 * started (that needs something running: RUN, PUSH). Cancelling one sets its `cancelled`; it's then
 * left out of every list. Only its maker is offered that, though any writer of the event may (PPR).
 */
import { createSignal, For, Match, onCleanup, Show, Switch, type JSX } from "solid-js";
import { make, mark, say } from "../../../src/inputs.ts";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { marked, mine, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { Modal } from "../surface.tsx";

/** One answer a person can give: the value their mark carries, and its words. */
export interface Answer {
  value: string | number;
  label: string;
  icon: string;
}

const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

function decodeAnswers(raw: Json | undefined): Answer[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((a) => (isObj(a) && (typeof a.value === "string" || typeof a.value === "number") && typeof a.label === "string" ? [{ value: a.value, label: a.label, icon: typeof a.icon === "string" ? a.icon : "check" }] : []));
}

/** The ways an event can repeat, as its maker is offered them, each worded from its first day. */
export const REPEATS = ["once", "weekly", "biweekly", "monthly", "yearly", "weekdays"] as const;
export type RepeatChoice = (typeof REPEATS)[number];

export const eventsOptions = options({
  kind: opt.text("event"),
  /** The prop answers mark. */
  prop: opt.text("interested"),
  /** The answers offered, the first counted on each card; choosing one's own answer again takes it back. */
  answers: opt.json([{ value: 1, label: "Interested", icon: "notifications" }], decodeAnswers),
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
  /** The kinds of the space's places an event can be held in, and shared into. */
  channels: opt.texts(["place.channel"]),
  share: opt.text("Copy Event Link"),
  /** Sharing into one of the space's places; `{name}` is the place. Empty, no sharing into places. */
  shareTo: opt.text("Share to #{name}"),
  /** The relation a message shares an event by. */
  shared: opt.text("event"),
  info: opt.text("Event Info"),
  cancel: opt.text("Cancel Event"),
  empty: opt.text("No upcoming events. Create one to get people together."),
  /** The repeats offered when making one; none, no repeat field. */
  repeats: opt.choices(REPEATS, ["once", "weekly", "biweekly", "monthly", "yearly", "weekdays"]),
});

export type EventsOptions = ReturnType<typeof eventsOptions.decode>;
export const decodeEvents = (o: Obj): EventsOptions => eventsOptions.decode(o);

/** Where an event is held: one of the space's places, or somewhere said in words. */
export type Where = { channel: string } | { place: string };

/**
 * How an event repeats, as Discord's recurrence rule has it: every `interval` days, weeks, months or
 * years from its first time; daily only on `byWeekday`'s days, monthly on the `n`th `day`, yearly on a
 * month's date. Days are Monday 0 to Sunday 6; months 1 to 12.
 */
export interface Recurrence {
  frequency: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  byWeekday: number[] | null;
  byNWeekday: { n: number; day: number } | null;
  byMonth: number | null;
  byMonthDay: number | null;
}

export interface Happening {
  id: string;
  name: string;
  description: string;
  /** ms since the epoch: the first time. */
  start: number;
  end: number;
  where: Where;
  /** Whether a cover picture is attached, as `image`. */
  cover: boolean;
  recurrence: Recurrence | null;
  by: { id: string; name: string } | null;
  cancelled: boolean;
}

const FREQUENCIES = ["daily", "weekly", "monthly", "yearly"] as const;
const int = (v: Json | undefined, lo: number, hi: number): number | null => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : null);

function recurrenceOf(v: Json | undefined): Recurrence | null {
  if (!isObj(v) || typeof v.frequency !== "string") return null;
  const frequency = FREQUENCIES.find((f) => f === v.frequency);
  if (frequency === undefined) return null;
  const days = Array.isArray(v.byWeekday) ? v.byWeekday.flatMap((d) => (int(d, 0, 6) === null ? [] : [d as number])) : [];
  const nth = isObj(v.byNWeekday) ? int(v.byNWeekday.n, 1, 5) : null;
  const nthDay = isObj(v.byNWeekday) ? int(v.byNWeekday.day, 0, 6) : null;
  return {
    frequency,
    interval: int(v.interval, 1, 52) ?? 1,
    byWeekday: days.length > 0 ? days : null,
    byNWeekday: nth === null || nthDay === null ? null : { n: nth, day: nthDay },
    byMonth: int(v.byMonth, 1, 12),
    byMonthDay: int(v.byMonthDay, 1, 31),
  };
}

/** An event's fields, or null where `t` isn't one or doesn't decode. */
export function eventOf(t: Thing, kind: string): Happening | null {
  const p = t.props;
  if (t.kind !== kind || p === undefined || typeof p.name !== "string" || typeof p.start !== "number" || typeof p.end !== "number") return null;
  const w = p.where;
  const where: Where | null = isObj(w) && typeof w.channel === "string" ? { channel: w.channel } : isObj(w) && typeof w.place === "string" ? { place: w.place } : null;
  if (where === null) return null;
  return { id: t.id, name: p.name, description: typeof p.description === "string" ? p.description : "", start: p.start, end: p.end, where, cover: isObj(p.image), recurrence: recurrenceOf(p.recurrence), by: t.owner === undefined ? null : { id: t.owner.id, name: t.owner.name }, cancelled: p.cancelled === true };
}

/** Monday 0 to Sunday 6. */
const weekday = (d: Date) => (d.getDay() + 6) % 7;

/** Each time an event starts, in order, from its first: one for an event that doesn't repeat. Times of day are kept in local time across clock changes. */
export function* startsOf(e: Pick<Happening, "start" | "recurrence">): Generator<number> {
  const r = e.recurrence;
  if (r === null) {
    yield e.start;
    return;
  }
  const first = new Date(e.start);
  const at = (y: number, m: number, d: number) => new Date(y, m, d, first.getHours(), first.getMinutes(), first.getSeconds()).getTime();
  const y0 = first.getFullYear();
  const m0 = first.getMonth();
  const d0 = first.getDate();
  for (let i = 0; ; i++) {
    switch (r.frequency) {
      case "daily": {
        const day = new Date(y0, m0, d0 + i * r.interval);
        if (r.byWeekday === null || r.byWeekday.includes(weekday(day))) yield at(day.getFullYear(), day.getMonth(), day.getDate());
        break;
      }
      case "weekly":
        yield at(y0, m0, d0 + i * 7 * r.interval);
        break;
      case "monthly": {
        const month = new Date(y0, m0 + i * r.interval, 1);
        if (r.byNWeekday === null) {
          const last = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
          if (d0 <= last) yield at(month.getFullYear(), month.getMonth(), d0);
          break;
        }
        const firstDay = (r.byNWeekday.day - weekday(month) + 7) % 7 + 1;
        const date = firstDay + (r.byNWeekday.n - 1) * 7;
        if (date <= new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) yield at(month.getFullYear(), month.getMonth(), date);
        break;
      }
      case "yearly": {
        const year = y0 + i * r.interval;
        const m = (r.byMonth ?? m0 + 1) - 1;
        const d = r.byMonthDay ?? d0;
        if (new Date(year, m, d).getMonth() === m) yield at(year, m, d);
        break;
      }
    }
  }
}

/** The time an event is at now or next: the first of its times that hasn't ended by `now`, or its last where all have. */
export function occurrenceOf(e: Pick<Happening, "start" | "end" | "recurrence">, now: number): { start: number; end: number } {
  const length = e.end - e.start;
  let last = e.start;
  let n = 0;
  for (const s of startsOf(e)) {
    last = s;
    if (s + length > now || ++n > 20_000) break;
  }
  return { start: last, end: last + length };
}

export type Stage = "coming" | "soon" | "live" | "ended";

export function stageOf(e: Pick<Happening, "start" | "end">, now: number, soonMinutes: number): Stage {
  if (now >= e.end) return "ended";
  if (now >= e.start) return "live";
  return e.start - now <= soonMinutes * 60_000 ? "soon" : "coming";
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const NTH = ["first", "second", "third", "fourth", "fifth"];

/** A repeat choice as a rule from an event's first time, or null for none. */
export function ruleOf(choice: RepeatChoice, start: number): Recurrence | null {
  const d = new Date(start);
  const base = { interval: 1, byWeekday: null, byNWeekday: null, byMonth: null, byMonthDay: null };
  switch (choice) {
    case "once":
      return null;
    case "weekly":
      return { ...base, frequency: "weekly", byWeekday: [weekday(d)] };
    case "biweekly":
      return { ...base, frequency: "weekly", interval: 2, byWeekday: [weekday(d)] };
    case "monthly":
      return { ...base, frequency: "monthly", byNWeekday: { n: Math.ceil(d.getDate() / 7), day: weekday(d) } };
    case "yearly":
      return { ...base, frequency: "yearly", byMonth: d.getMonth() + 1, byMonthDay: d.getDate() };
    case "weekdays":
      return { ...base, frequency: "daily", byWeekday: [0, 1, 2, 3, 4] };
  }
}

/** How a rule repeats, in words. */
export function repeatWords(r: Recurrence): string {
  const day = (n: number) => DAYS[n] ?? "";
  switch (r.frequency) {
    case "daily":
      return r.byWeekday?.join() === "0,1,2,3,4" ? "Every weekday (Monday to Friday)" : r.byWeekday === null ? "Daily" : `Every ${r.byWeekday.map(day).join(", ")}`;
    case "weekly":
      return `${r.interval === 2 ? "Every other" : "Weekly on"} ${r.byWeekday === null ? "week" : r.byWeekday.map(day).join(", ")}`;
    case "monthly":
      return r.byNWeekday === null ? "Monthly" : `Monthly on the ${NTH[r.byNWeekday.n - 1] ?? ""} ${day(r.byNWeekday.day)}`;
    case "yearly":
      return r.byMonth === null || r.byMonthDay === null ? "Annually" : `Annually on ${MONTHS[r.byMonth - 1] ?? ""} ${String(r.byMonthDay)}`;
  }
}

const recurrenceJson = (r: Recurrence): Json => ({ frequency: r.frequency, interval: r.interval, byWeekday: r.byWeekday, byNWeekday: r.byNWeekday, byMonth: r.byMonth, byMonthDay: r.byMonthDay });

export interface EventsNeeds {
  changes: (listener: () => void) => () => void;
  items: (scope: string, depth: number) => Promise<Thing[]>;
  thing: (id: string, depth: number) => Promise<Thing>;
  /** The space shown, with the places in it an event can be held in. */
  space: () => { id: string; places: { id: string; name: string; kind: string }[] };
  act: (action: Action) => Promise<Outcome>;
  /** Attaches a file's bytes to a thing as `prop`. */
  upload: (scope: string, prop: string, file: Blob, progress: (sent: number, total: number) => void) => Promise<Outcome>;
  /** Where a thing's attached picture is served. */
  blob: (scope: string, prop: string) => string;
  /** Each person's latest mark of `prop` in `item`. */
  voters: (item: string, prop: string) => Promise<{ id: string; name: string; value: string }[]>;
  /** A link to an event, to share. */
  link: (id: string) => string;
  /** The viewer. */
  me: () => string;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function events(o: EventsOptions, n: EventsNeeds) {
  return {
    draw: () => <Events o={o} n={n} />,
    item: (item: Thing) => {
      const shared = item.relations?.find((r) => r.rel === o.shared)?.to.id;
      return shared === undefined ? null : <SharedEvent o={o} n={n} id={shared} />;
    },
  };
}

function createNow(every: number): () => number {
  const [now, setNow] = createSignal(Date.now());
  const t = setInterval(() => { setNow(Date.now()); }, every);
  onCleanup(() => { clearInterval(t); });
  return now;
}

const when = (at: number) => new Date(at).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The event as it is at `now`: its fields with the times of the occurrence now or next. */
const atNow = (e: Happening, now: number): Happening => ({ ...e, ...occurrenceOf(e, now) });

function Events(props: { o: EventsOptions; n: EventsNeeds }) {
  const { o, n } = props;
  const now = createNow(30_000);
  const read = createRead(n.changes, n.items, () => [n.space().id, 0]);
  const list = () =>
    (readyValue(read()) ?? [])
      .flatMap((t) => {
        const e = eventOf(t, o.kind);
        return e === null || e.cancelled ? [] : [{ e: atNow(e, now()), t }];
      })
      .sort((a, b) => Number(stageOf(a.e, now(), o.soon) === "ended") - Number(stageOf(b.e, now(), o.soon) === "ended") || a.e.start - b.e.start);
  const coming = () => list().filter((x) => stageOf(x.e, now(), o.soon) !== "ended");
  const [open, setOpen] = createSignal(false);
  const [making, setMaking] = createSignal(false);
  const [detail, setDetail] = createSignal<{ id: string; tab: number } | null>(null);
  const label = () => (coming().length === 0 ? o.none : (o.label[coming().length === 1 ? 0 : 1] ?? o.none).replace("{n}", String(coming().length)));
  const opened = () => {
    const d = detail();
    const x = d === null ? undefined : list().find((l) => l.t.id === d.id);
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
                  <li class="events-upcoming-item" data-id={x.t.id}>
                    <button type="button" class="events-upcoming-open" onClick={() => { show(x.t.id); }}>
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

/** An event a message shares, read through the message: its card where the reader may read it. */
function SharedEvent(props: { o: EventsOptions; n: EventsNeeds; id: string }) {
  const now = createNow(30_000);
  const read = createRead(props.n.changes, props.n.thing, () => [props.id, 1]);
  const [open, setOpen] = createSignal(false);
  const found = () => {
    const t = readyValue(read());
    const e = t?.held === true ? eventOf(t, props.o.kind) : null;
    return t === null || e === null ? null : { t, e: atNow(e, now()) };
  };
  return (
    <div class="event-shared">
      <Show when={found()} fallback={<p class="closed">This event isn't shared with you.</p>}>
        {(x) => (
          <Show when={!x().e.cancelled} fallback={<p class="closed">This event was cancelled.</p>}>
            <SharedCard o={props.o} n={props.n} x={x()} now={now()} open={open()} setOpen={setOpen} />
          </Show>
        )}
      </Show>
    </div>
  );
}

function SharedCard(props: { o: EventsOptions; n: EventsNeeds; x: { t: Thing; e: Happening }; now: number; open: boolean; setOpen: (v: boolean) => void }) {
  return (
    <>
      <EventCard o={props.o} n={props.n} e={props.x.e} t={props.x.t} now={props.now} show={() => { props.setOpen(true); }} />
      <Show when={props.open}>
        <EventPage o={props.o} n={props.n} e={props.x.e} t={props.x.t} now={props.now} tab={0} onClose={() => { props.setOpen(false); }} />
      </Show>
    </>
  );
}

function placeName(n: EventsNeeds, where: Where): string {
  if ("place" in where) return where.place;
  const c = n.space().places.find((p) => p.id === where.channel);
  return c === undefined ? "a channel" : c.name;
}

const countOf = (t: Thing, prop: string, a: Answer | undefined) => (a === undefined ? 0 : (marked(t, prop).byValue[String(a.value)] ?? 0));

/** The answers as buttons, the viewer's own pressed; pressing it again takes it back. */
function Answers(props: { o: EventsOptions; n: EventsNeeds; t: Thing }) {
  const answering = useFailure();
  const mineNow = () => mine(props.t, props.o.prop);
  return (
    <span class="event-answers" role="group" aria-label="Your answer">
      <For each={props.o.answers}>
        {(a) => (
          <button type="button" class="event-answer" data-answer={String(a.value)} aria-pressed={mineNow() === a.value} onClick={() => void answering.attempt(props.n.act(mark(props.t.id, props.o.prop, mineNow() === a.value ? 0 : a.value)))}>
            {props.n.icon(a.icon)} {a.label}
          </button>
        )}
      </For>
      <Failed reason={answering.failed()} />
    </span>
  );
}

/** Copying the event's link, and sharing it into one of the space's places as a message. */
function Share(props: { o: EventsOptions; n: EventsNeeds; e: Happening }) {
  const { o, n } = props;
  const [open, setOpen] = createSignal(false);
  const [said, setSaid] = createSignal<string | null>(null);
  const sharing = useFailure();
  const places = () => (o.shareTo === "" ? [] : n.space().places.filter((p) => o.channels.includes(p.kind)));
  const copy = () => {
    const link = n.link(props.e.id);
    setOpen(false);
    void navigator.clipboard.writeText(link).then(
      () => { setSaid("Copied!"); },
      () => { setSaid(link); },
    );
  };
  const shareTo = async (place: { id: string; name: string }) => {
    setOpen(false);
    const out = await sharing.attempt(n.act(say(place.id, "", { openTo: n.space().id, relations: [{ rel: o.shared, to: props.e.id }] })));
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
      <Show when={props.e.recurrence}>{(r) => <span class="event-repeats">{repeatWords(r())}</span>}</Show>
    </span>
  );
}

/** One event as a card; `t` absent, a preview of one being made, with nothing to press. */
function EventCard(props: { o: EventsOptions; n: EventsNeeds; e: Happening; t?: Thing; now: number; preview?: string | null; show?: (id: string, tab?: number) => void }) {
  const { o, n } = props;
  const stage = () => stageOf(props.e, props.now, o.soon);
  const first = () => o.answers[0];
  const count = () => (props.t === undefined ? 0 : countOf(props.t, o.prop, first()));
  const cover = () => props.preview ?? (props.e.cover ? n.blob(props.e.id, "image") : null);
  return (
    <article class="event-card" data-stage={stage()} data-id={props.t?.id}>
      <Show when={cover()}>{(src) => <img class="event-cover" src={src()} alt="" />}</Show>
      <div class="event-top">
        <When o={o} n={n} e={props.e} now={props.now} />
        <Show when={first()}>
          {(a) => (
            <button type="button" class="event-interested-count" disabled={props.t === undefined} aria-label={`${String(count())} ${a().label.toLowerCase()}`} onClick={() => { if (props.t !== undefined) props.show?.(props.t.id, 1); }}>
              {n.icon("members")} {count()}
            </button>
          )}
        </Show>
      </div>
      <h3 class="event-name">
        <Show when={props.t !== undefined && props.show !== undefined} fallback={props.e.name}>
          <button type="button" class="event-name-open" onClick={() => { if (props.t !== undefined) props.show?.(props.t.id); }}>
            {props.e.name}
          </button>
        </Show>
      </h3>
      <Show when={props.e.description !== ""}>
        <p class="event-description">{props.e.description}</p>
      </Show>
      <div class="event-foot">
        <span class="event-where">
          {"channel" in props.e.where ? n.icon("hash") : n.icon("location")} {placeName(n, props.e.where)}
        </span>
        <Show when={props.t}>
          {(t) => (
            <span class="event-actions">
              <Share o={o} n={n} e={props.e} />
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
function EventPage(props: { o: EventsOptions; n: EventsNeeds; e: Happening; t: Thing; now: number; tab: number; onClose: () => void }) {
  const { o, n } = props;
  const [tab, setTab] = createSignal(Math.min(props.tab, o.answers.length));
  const read = createRead(n.changes, n.voters, () => [props.t.id, o.prop]);
  const who = (a: Answer) => (readyValue(read()) ?? []).filter((v) => v.value === String(a.value));
  const cover = () => (props.e.cover ? n.blob(props.e.id, "image") : null);
  const cancelling = useFailure();
  return (
    <Modal label={props.e.name} class="event-page" onClose={props.onClose}>
      <Show when={cover()}>{(src) => <img class="event-cover" src={src()} alt="" />}</Show>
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
            <button type="button" role="tab" class="event-tab" data-answer={String(a.value)} aria-selected={tab() === i() + 1} onClick={() => setTab(i() + 1)}>
              {countOf(props.t, o.prop, a)} {a.label}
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
                  <dd class="event-info-by">{b().name}</dd>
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
        <Show when={props.e.by?.id === n.me()}>
          <button type="button" class="event-cancel" onClick={() => void cancelling.attempt(n.act({ do: "set", scope: props.t.id, prop: "cancelled", value: true })).then((out) => { if (out.ok) props.onClose(); })}>
            {o.cancel}
          </button>
        </Show>
        <Failed reason={cancelling.failed()} />
        <Share o={o} n={n} e={props.e} />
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
  const places = () => n.space().places.filter((p) => o.channels.includes(p.kind));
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
  const rule = () => (Number.isNaN(start()) ? null : ruleOf(repeat(), start()));
  const whereProblem = () => (inChannel() ? (channel() === "" ? "Choose a channel." : null) : place().trim() === "" ? "Say where it is." : null);
  const whatProblem = () => {
    if (name().trim() === "") return "Give it a topic.";
    if (Number.isNaN(start())) return "Choose when it starts.";
    if (Number.isNaN(end())) return "Choose when it ends.";
    if (end() <= start()) return "It has to end after it starts.";
    return null;
  };
  const happening = (): Happening => ({ id: "", name: name().trim(), description: description().trim(), start: start(), end: end(), where: where(), cover: false, recurrence: rule(), by: null, cancelled: false });
  const choiceWords = (c: RepeatChoice) => {
    if (c === "once") return "Does not repeat";
    const r = Number.isNaN(start()) ? null : ruleOf(c, start());
    return r === null ? c : repeatWords(r);
  };
  const create = async () => {
    const space = n.space().id;
    const r = rule();
    const out = await making.attempt(n.act(make(o.kind, { in: space, props: { name: name().trim(), description: description().trim(), start: start(), end: end(), where: where(), ...(r === null ? {} : { recurrence: recurrenceJson(r) }) }, readers: [`read@${space}`], writers: [`write@${space}`] })));
    if (!out.ok || out.made === undefined) return;
    const f = file();
    if (f !== null) {
      const up = await making.attempt(n.upload(out.made, "image", f, () => undefined));
      if (!up.ok) return;
    }
    props.onClose();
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
          <EventCard o={o} n={n} e={happening()} now={props.now} preview={preview()} />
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
