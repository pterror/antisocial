/**
 * Things from the newest back, as far as somebody has looked: the newest rows, which the server
 * follows, and pages before those, each a view of its own. One list, without gaps.
 */
import type { Client, Opened } from "./client.ts";
import type { Args, Key, Row } from "./protocol.ts";

/**
 * What a timeline is of: a view whose rows are newest first and that takes `before` and `count`. One
 * of several places' (`feed`, `feed_of`) can have a thing more than once, by the places it's in. In
 * `ranked` the best are first instead, by a score that takes the place of when they came.
 */
export interface Line {
  view: "place" | "feed" | "feed_of" | "ranked";
  args: Args;
}

export const placeLine = (place: Key): Line => ({ view: "place", args: { place } });
export const rankedLine = (place: Key, ranking: string): Line => ({ view: "ranked", args: { place, ranking } });

interface Page {
  count: number;
  view: Opened;
  /** Rows shown for it until it has been answered: those the newest view let go. */
  had: Rows;
  /** Where the row is that it has to go back to, for none to be left out before the page after it. */
  to: number;
}

type Before = { before: number; before_thing?: Key } | { after: number; after_thing: Key };

/** Rows by the ids their view gives them: a thing's key, or in a line of several places its place's too. */
type Rows = readonly (readonly [string, Row])[];

export class Timeline {
  private readonly newest: Opened;
  /** From the newest to the oldest. */
  private pages: Page[] = [];
  private readonly stops = new Set<() => void>();
  private readonly watchers = new Set<(rows: ReadonlySet<string> | null, order: boolean) => void>();
  private byId: ReadonlyMap<string, Row> | null = null;
  /** The newest view's rows as they last were, where the server says them again instead of what left. */
  private last: Rows = [];

  constructor(private readonly client: Client, readonly line: Line, private readonly count: number) {
    this.newest = client.open(line.view, { ...line.args, count });
    this.last = rowsOf(this.newest);
    this.stops.add(client.onTrimmed(this.newest, (rows) => { this.fill(rows.map((r) => [this.id(r), r]), { before: (rows[0]?.pos ?? 0) + 1 }); }));
    this.stops.add(this.newest.watch(() => { this.keep(); }));
    this.listen(this.newest);
  }

  get state(): Opened["state"] {
    return this.newest.state;
  }
  get refusal(): Opened["refusal"] {
    return this.newest.refusal;
  }

  /** Whether the server has said what's newest now. */
  get current(): boolean {
    return this.newest.current;
  }

  /** Every row held by its id, newest first. */
  rows(): ReadonlyMap<string, Row> {
    if (this.byId !== null) return this.byId;
    const out = new Map(rowsOf(this.newest));
    for (const p of this.pages) for (const [id, r] of p.view.state === "ready" ? rowsOf(p.view) : p.had) if (!out.has(id)) out.set(id, r);
    return (this.byId = out);
  }

  /** Whether the first thing ever put there is among the rows. */
  get whole(): boolean {
    const last = this.pages.at(-1);
    if (last === undefined) return this.newest.state === "refused" || (this.newest.state === "ready" && this.newest.current && this.newest.ended);
    return last.view.state === "ready" && last.view.ended;
  }

  /** Whether everything asked for has been answered. */
  get settled(): boolean {
    return this.newest.state !== "waiting" && this.pages.every((p) => p.view.state !== "waiting");
  }

  /** Asks for `count` more, further back. Nothing if there's nothing more, or some are on their way. */
  older(count: number): void {
    const end = this.pages.at(-1)?.view ?? this.newest;
    // One that was refused is asked for again by the client, and what's after it can't be known before.
    if (this.whole || !this.settled || !this.newest.current || end.state !== "ready") return;
    const last = end.reached as unknown as Row | undefined;
    if (last === undefined) return;
    this.page(this.beyond(last), count, [], this.at(last), this.pages.length);
  }

  watch(fn: (rows: ReadonlySet<string> | null, order: boolean) => void): () => void {
    this.watchers.add(fn);
    return () => { this.watchers.delete(fn); };
  }

  close(): void {
    for (const stop of this.stops) stop();
    this.watchers.clear();
    this.newest.close();
    for (const p of this.pages) p.view.close();
  }

  private listen(v: Opened): () => void {
    const stop = v.watch((rows, order) => {
      this.byId = null;
      for (const fn of [...this.watchers]) fn(rows, order);
    });
    this.stops.add(stop);
    return stop;
  }

  private id(r: Row): string {
    return this.line.view === "place" || this.line.view === "ranked" ? r.thing : `${r.place ?? ""}/${r.thing}`;
  }

  /** Where a row is in the line, which goes from the highest down. */
  private at(r: Row): number {
    return this.line.view === "ranked" ? (r.score ?? 0) : r.pos;
  }

  /** What comes after a row. Things in several places can be as old as each other. */
  private beyond(r: Row): Before {
    if (this.line.view === "ranked") return { after: this.at(r), after_thing: r.thing };
    return { before: r.pos, ...(this.line.view === "place" ? {} : { before_thing: r.thing }) };
  }

  /** Where the server says the newest again rather than each that comes, those pushed out by what's new are found here. */
  private keep(): void {
    if (this.newest.tail) return;
    const was = this.last;
    this.last = rowsOf(this.newest);
    const oldest = this.last.at(-1)?.[1];
    if (this.pages.length === 0 || oldest === undefined || this.last.length < this.count) return;
    const now = new Set(this.last.map(([id]) => id));
    this.fill(was.filter(([id, r]) => !now.has(id) && this.at(r) < this.at(oldest)), this.beyond(oldest));
  }

  /** The rows that the newest view no longer has go on being shown, by a page that follows them; it's `before` what the newest has. */
  private fill(rows: Rows, before: Before): void {
    const last = rows.at(-1);
    if (last === undefined) return;
    const at = this.pages[0];
    // Each row that leaves would be a page; they're gathered into the newest one until it's as large as any other.
    if (at !== undefined && at.count < (this.client.hello?.keep ?? 0) && at.had.length > 0) {
      const was = at.view.state === "ready" ? rowsOf(at.view) : at.had;
      // One may leave twice, if it came again meanwhile.
      const had = [...rows, ...was.filter(([id]) => !rows.some(([x]) => x === id))];
      this.pages.shift();
      at.view.close();
      this.page(before, had.length, had, at.to, 0);
    } else this.page(before, rows.length, rows, this.at(last[1]), 0);
  }

  private page(before: Before, count: number, had: Rows, to: number, at: number): void {
    const view = this.client.open(this.line.view, { ...this.line.args, ...before, count });
    const page = { count, view, had, to };
    this.pages.splice(at, 0, page);
    this.stops.add(view.watch(() => { this.reach(page); }));
    this.listen(view);
    this.byId = null;
    // One somebody else has open, or had a moment ago, is there already and says nothing.
    if (view.state !== "waiting") for (const fn of [...this.watchers]) fn(null, true);
  }

  /** More may have come at once than the page is long, leaving some out between it and the next, which are asked for too. */
  private reach(p: Page): void {
    const at = this.pages.indexOf(p);
    const last = rowsOf(p.view).at(-1)?.[1];
    if (at < 0 || !p.view.current || last === undefined || p.view.ids.length < p.count || this.at(last) <= p.to) return;
    const { to } = p;
    p.to = this.at(last);
    this.page(this.beyond(last), p.count, p.had, to, at + 1);
  }
}

const rowsOf = (v: Opened): Rows => v.ids.flatMap((id) => { const r = v.rows.get(id); return r === undefined ? [] : [[id, r as unknown as Row] as const]; });
