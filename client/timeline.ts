/**
 * A place's things from its newest back, as far as somebody has looked: its newest rows, which the
 * server follows, and pages before those, each a view of its own. One list, without gaps.
 */
import type { Client, Opened } from "./client.ts";
import type { Key, Row } from "./protocol.ts";

interface Page {
  /** The position everything in it is before. */
  before: number;
  count: number;
  view: Opened;
  /** Rows shown for it until it has been answered: those the newest view let go. */
  had: readonly Row[];
}

export class Timeline {
  private readonly newest: Opened;
  /** From the newest to the oldest. */
  private pages: Page[] = [];
  private readonly stops = new Set<() => void>();
  private readonly watchers = new Set<(rows: ReadonlySet<Key> | null, order: boolean) => void>();
  private list: readonly Row[] | null = null;
  private byKey: ReadonlyMap<Key, Row> | null = null;

  constructor(private readonly client: Client, readonly place: Key, private readonly count: number) {
    this.newest = client.open("place", { place, count });
    this.stops.add(client.onTrimmed(this.newest, (rows) => { this.fill(rows); }));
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

  /** Every row held, newest first. */
  rows(): readonly Row[] {
    if (this.list !== null) return this.list;
    const out: Row[] = [];
    const seen = new Set<Key>();
    const take = (r: Row | undefined) => {
      if (r === undefined || seen.has(r.thing)) return;
      seen.add(r.thing);
      out.push(r);
    };
    for (const id of this.newest.ids) take(this.newest.rows.get(id) as unknown as Row);
    for (const p of this.pages) {
      if (p.view.state === "ready") for (const id of p.view.ids) take(p.view.rows.get(id) as unknown as Row);
      else for (const r of p.had) take(r);
    }
    this.byKey = new Map(out.map((r) => [r.thing, r]));
    return (this.list = out);
  }

  row(thing: Key): Row | undefined {
    this.rows();
    return this.byKey?.get(thing);
  }

  /** Whether the first thing ever put there is among the rows. */
  get whole(): boolean {
    const last = this.pages.at(-1);
    if (last === undefined) return this.newest.state === "refused" || (this.newest.state === "ready" && this.newest.current && this.newest.ids.length < this.count);
    return last.view.state === "ready" && last.view.ids.length < last.count;
  }

  /** Whether everything asked for has been answered. */
  get settled(): boolean {
    return this.newest.state !== "waiting" && this.pages.every((p) => p.view.state !== "waiting");
  }

  /** Asks for `count` more, further back. Nothing if there's nothing more, or some are on their way. */
  older(count: number): void {
    if (this.whole || !this.settled || !this.newest.current) return;
    const last = this.rows().at(-1);
    if (last === undefined) return;
    this.page(last.pos, count, [], this.pages.length);
  }

  watch(fn: (rows: ReadonlySet<Key> | null, order: boolean) => void): () => void {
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
      this.list = null;
      for (const fn of [...this.watchers]) fn(rows, order);
    });
    this.stops.add(stop);
    return stop;
  }

  /** The rows that the newest view no longer has go on being shown, by a page that follows them. */
  private fill(rows: readonly Row[]): void {
    const first = rows[0];
    if (first === undefined) return;
    const at = this.pages[0];
    // Each row that leaves would be a page; they're gathered into the newest one until it's as large as any other.
    if (at !== undefined && at.count < (this.client.hello?.keep ?? 0) && at.had.length > 0) {
      const was = at.view.state === "ready" ? at.view.ids.flatMap((id) => (at.view.rows.get(id) as unknown as Row | undefined) ?? []) : at.had;
      // One may leave twice, if it came again meanwhile.
      const had = [...rows, ...was.filter((r) => !rows.some((x) => x.thing === r.thing))];
      this.pages.shift();
      at.view.close();
      this.page(first.pos + 1, had.length, had, 0);
    } else this.page(first.pos + 1, rows.length, rows, 0);
  }

  private page(before: number, count: number, had: readonly Row[], at: number): void {
    const view = this.client.open("place", { place: this.place, before, count });
    this.pages.splice(at, 0, { before, count, view, had });
    this.listen(view);
    this.list = null;
  }
}
