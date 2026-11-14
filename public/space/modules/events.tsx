/**
 * A space's scheduled events: a button saying how many there are, the list of them as cards, and
 * making one in steps (where, what and when, a preview). An event is a thing of the options' `kind`
 * born in the space, so the space's readers have it; this module decodes it and nothing else does.
 * Interest is a mark in the event, each person's latest counted once. Whether an event is coming,
 * starting soon, live or over is worked out from its times by whoever looks; nothing changes it when
 * the time comes, and nobody is told it started (that needs something running: RUN, PUSH).
 */
import { createSignal, For, onCleanup, Show, type JSX } from "solid-js";
import { make, mark } from "../../../src/inputs.ts";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { marked, mine, type Thing } from "../../things.ts";
import { opt, options, type Obj } from "../options.ts";
import { createRead, readyValue } from "../read.ts";
import { Failed, useFailure } from "../../failure.tsx";
import { Modal } from "../surface.tsx";

export const eventsOptions = options({
  kind: opt.text("event"),
  /** The prop interest marks. */
  prop: opt.text("interested"),
  /** The button opening the list, for one event and for more; `{n}` is how many are coming or live. */
  label: opt.texts(["{n} Event", "{n} Events"]),
  /** The button while none are coming. */
  none: opt.text("Events"),
  create: opt.text("Create Event"),
  interested: opt.text("Interested"),
  /** How many minutes before its start an event is starting soon. */
  soon: opt.int(60),
  soonWords: opt.text("Starting soon"),
  live: opt.text("Live now"),
  ended: opt.text("Ended"),
  /** The kinds of the space's places an event can be held in. */
  channels: opt.texts(["place.channel"]),
  share: opt.text("Copy Event Link"),
  empty: opt.text("No upcoming events. Create one to get people together."),
});

export type EventsOptions = ReturnType<typeof eventsOptions.decode>;
export const decodeEvents = (o: Obj): EventsOptions => eventsOptions.decode(o);

/** Where an event is held: one of the space's places, or somewhere said in words. */
export type Where = { channel: string } | { place: string };

export interface Happening {
  id: string;
  name: string;
  description: string;
  /** ms since the epoch. */
  start: number;
  end: number;
  where: Where;
  /** Whether a cover picture is attached, as `image`. */
  cover: boolean;
}

const isObj = (v: Json | undefined): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** An event's fields, or null where `t` isn't one or doesn't decode. */
export function eventOf(t: Thing, kind: string): Happening | null {
  const p = t.props;
  if (t.kind !== kind || p === undefined || typeof p.name !== "string" || typeof p.start !== "number" || typeof p.end !== "number") return null;
  const w = p.where;
  const where: Where | null = isObj(w) && typeof w.channel === "string" ? { channel: w.channel } : isObj(w) && typeof w.place === "string" ? { place: w.place } : null;
  if (where === null) return null;
  return { id: t.id, name: p.name, description: typeof p.description === "string" ? p.description : "", start: p.start, end: p.end, where, cover: isObj(p.image) };
}

export type Stage = "coming" | "soon" | "live" | "ended";

export function stageOf(e: Pick<Happening, "start" | "end">, now: number, soonMinutes: number): Stage {
  if (now >= e.end) return "ended";
  if (now >= e.start) return "live";
  return e.start - now <= soonMinutes * 60_000 ? "soon" : "coming";
}

export interface EventsNeeds {
  changes: (listener: () => void) => () => void;
  items: (scope: string, depth: number) => Promise<Thing[]>;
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
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function events(o: EventsOptions, n: EventsNeeds) {
  return { draw: () => <Events o={o} n={n} /> };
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
  const read = createRead(n.changes, n.items, () => [n.space().id, 0]);
  const list = () =>
    (readyValue(read()) ?? [])
      .flatMap((t) => {
        const e = eventOf(t, o.kind);
        return e === null ? [] : [{ e, t }];
      })
      .sort((a, b) => Number(stageOf(a.e, now(), o.soon) === "ended") - Number(stageOf(b.e, now(), o.soon) === "ended") || a.e.start - b.e.start);
  const upcoming = () => list().filter((x) => stageOf(x.e, now(), o.soon) !== "ended").length;
  const [open, setOpen] = createSignal(false);
  const [making, setMaking] = createSignal(false);
  const label = () => (upcoming() === 0 ? o.none : (o.label[upcoming() === 1 ? 0 : 1] ?? o.none).replace("{n}", String(upcoming())));
  return (
    <div class="events">
      <button type="button" class="events-open" aria-haspopup="dialog" onClick={() => { setOpen(true); }}>
        {n.icon("calendar")} <span class="events-count">{label()}</span>
      </button>
      <Show when={open() && !making()}>
        <Modal label={label()} class="events-list" onClose={() => { setOpen(false); }}>
          <header class="events-head">
            {n.icon("calendar")}
            <h2 class="events-title">{label()}</h2>
            <button type="button" class="events-create" onClick={() => { setMaking(true); }}>
              {o.create}
            </button>
            <button type="button" class="close" onClick={() => { setOpen(false); }}>
              {n.icon("close", "Close")}
            </button>
          </header>
          <ul class="events-cards">
            <For each={list()} fallback={<li class="empty">{o.empty}</li>}>
              {(x) => (
                <li>
                  <EventCard o={o} n={n} e={x.e} t={x.t} now={now()} />
                </li>
              )}
            </For>
          </ul>
        </Modal>
      </Show>
      <Show when={making()}>
        <MakeEvent o={o} n={n} now={now()} onClose={() => { setMaking(false); }} />
      </Show>
    </div>
  );
}

function placeName(n: EventsNeeds, where: Where): string {
  if ("place" in where) return where.place;
  const c = n.space().places.find((p) => p.id === where.channel);
  return c === undefined ? "a channel" : c.name;
}

/** One event as a card; `t` absent, a preview of one being made, with nothing to press. */
function EventCard(props: { o: EventsOptions; n: EventsNeeds; e: Happening; t?: Thing; now: number; preview?: string | null }) {
  const { o, n } = props;
  const stage = () => stageOf(props.e, props.now, o.soon);
  const interest = useFailure();
  const [who, setWho] = createSignal(false);
  const [copied, setCopied] = createSignal<string | null>(null);
  const count = () => (props.t === undefined ? 0 : (marked(props.t, o.prop).byValue["1"] ?? 0));
  const mineNow = () => props.t !== undefined && mine(props.t, o.prop) === 1;
  const cover = () => props.preview ?? (props.e.cover ? n.blob(props.e.id, "image") : null);
  const share = () => {
    const link = n.link(props.e.id);
    void navigator.clipboard.writeText(link).then(
      () => { setCopied("Copied!"); },
      () => { setCopied(link); },
    );
  };
  return (
    <article class="event-card" data-stage={stage()} data-id={props.t?.id}>
      <Show when={cover()}>{(src) => <img class="event-cover" src={src()} alt="" />}</Show>
      <div class="event-top">
        <span class="event-when" data-stage={stage()}>
          <Show when={stage() === "coming"} fallback={<span class="event-stage">{stage() === "soon" ? o.soonWords : stage() === "live" ? o.live : o.ended}</span>}>
            {n.icon("calendar")} <time datetime={new Date(props.e.start).toISOString()}>{when(props.e.start)}</time>
          </Show>
        </span>
        <button type="button" class="event-interested-count" disabled={props.t === undefined} aria-label={`${String(count())} interested`} onClick={() => { setWho(true); }}>
          {n.icon("members")} {count()}
        </button>
      </div>
      <h3 class="event-name">{props.e.name}</h3>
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
              <button type="button" class="event-share" onClick={share}>
                {n.icon("share", o.share)}
              </button>
              <Show when={stage() !== "ended"}>
                <button type="button" class="event-interested" aria-pressed={mineNow()} onClick={() => void interest.attempt(n.act(mark(t().id, o.prop, mineNow() ? 0 : 1)))}>
                  {n.icon("notifications")} {o.interested}
                </button>
              </Show>
            </span>
          )}
        </Show>
      </div>
      <Show when={copied()}>{(c) => <p class="event-copied" role="status">{c()}</p>}</Show>
      <Failed reason={interest.failed()} />
      <Show when={who() ? props.t : undefined}>
        {(t) => <Interested o={o} n={n} t={t()} name={props.e.name} onClose={() => { setWho(false); }} />}
      </Show>
    </article>
  );
}

function Interested(props: { o: EventsOptions; n: EventsNeeds; t: Thing; name: string; onClose: () => void }) {
  const read = createRead(props.n.changes, props.n.voters, () => [props.t.id, props.o.prop]);
  return (
    <Modal label={`${props.o.interested}: ${props.name}`} class="event-who" onClose={props.onClose}>
      <h2 class="event-who-title">
        {props.o.interested} · {props.name}
      </h2>
      <ul class="event-who-list">
        <For each={(readyValue(read()) ?? []).filter((v) => v.value === "1")} fallback={<li class="empty">No one yet.</li>}>
          {(v) => <li class="event-who-person">{v.name}</li>}
        </For>
      </ul>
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
  const whereProblem = () => (inChannel() ? (channel() === "" ? "Choose a channel." : null) : place().trim() === "" ? "Say where it is." : null);
  const whatProblem = () => {
    if (name().trim() === "") return "Give it a topic.";
    if (Number.isNaN(start())) return "Choose when it starts.";
    if (Number.isNaN(end())) return "Choose when it ends.";
    if (end() <= start()) return "It has to end after it starts.";
    return null;
  };
  const happening = (): Happening => ({ id: "", name: name().trim(), description: description().trim(), start: start(), end: end(), where: where(), cover: false });
  const create = async () => {
    const space = n.space().id;
    const out = await making.attempt(n.act(make(o.kind, { in: space, props: { name: name().trim(), description: description().trim(), start: start(), end: end(), where: where() }, readers: [`read@${space}`], writers: [`write@${space}`] })));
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
