/**
 * A device: one replica of the world (a phone, a laptop) holding the keys of whoever uses it, and a
 * connection to a relay. Every write goes through here, so whatever a device makes reaches the relay
 * as ops; every read is of this replica only.
 *
 * Which being a device reads as matters: a pull proves read access with that being's key, so a
 * device holding two personas fetches as one or the other, never as both at once.
 *
 * Invariant: an op the core refuses here is never sent. An item born in a container is one op, and
 * whether it belongs there is the core's verdict (`belongsIn`) on that op, so it either reaches the
 * relay whole or not at all. The core keeps every op it signs, refused or not, and has no way to try
 * an op without signing it, so a refused item stays in this replica (`refusedHere`); views leave it out.
 */
import { World, type Identity, type Signal } from "./core.ts";
import { newestAfter, type Page } from "./paging.ts";
import { Link, LinkError, type Backoff } from "./link.ts";
import { Kind, PROTOCOL, ProtocolError, signalBody, signalOf, signalsOf, type Header, type Message } from "./protocol.ts";

export type JsonObject = NonNullable<Parameters<World["create"]>[2]>;
export type LoroChange = Parameters<World["changeLoro"]>[3][number];

export class DeviceError extends Error {}

export type Made = { ok: true; id: string } | { ok: false; reason: string };

/** How many items a fetch asks for per container. */
const ITEMS_PER_FETCH = 200;

export class Device {
  readonly world: World;
  private readonly link: Link;
  /** Scopes subscribed to at the relay, and as whom: new items in them are subscribed to as the same reader. */
  private readonly subscribed = new Map<string, Identity>();
  /** Containers whose items were listed from the relay, and as whom; listed again after a reconnect. */
  private readonly listed = new Map<string, Identity>();
  private readonly listeners = new Set<() => void>();
  private readonly signalListeners = new Set<(scope: string) => void>();
  /** Scopes whose live signals were asked of the relay on the current connection. */
  private readonly signalsAsked = new Set<string>();
  /** Beings whose keys this device holds, by being id. */
  readonly beings = new Map<string, Identity>();
  /** Items made here that the core refused; held by this replica, never sent. */
  readonly refusedHere = new Set<string>();
  private lastItemAt = 0;

  constructor(
    readonly name: string,
    /** The newest protocol version to speak, for testing against older relays. */
    speaks = PROTOCOL,
    backoff?: Backoff,
  ) {
    this.world = new World(name);
    this.link = new Link(name, speaks, { unasked: (m) => { this.forwarded(m); }, resumed: () => void this.resume() }, backoff);
  }

  /** The protocol version agreed with the relay on the current connection. */
  get protocol(): number {
    return this.link.protocol;
  }

  get connected(): boolean {
    return this.link.connected;
  }

  /** Connect, agreeing a protocol version; from then on the device reconnects by itself until `close`. */
  connect(url: string): Promise<void> {
    return this.link.connect(url);
  }

  close(): void {
    this.link.close();
  }

  /**
   * After a reconnect: the relay forgot this device's subscriptions, and anything forwarded while
   * the device was away never came. Subscribe again, then catch up every subscribed scope and listed
   * container. One round trip per scope; a batched pull would be cheaper (CORE-FINDINGS 6).
   */
  private async resume(): Promise<void> {
    this.signalsAsked.clear();
    const subs = [...this.subscribed];
    const lists = [...this.listed];
    try {
      await Promise.all([
        ...subs.map(async ([scope, reader]) => {
          const proof = this.world.proveSession(reader.key);
          const sub = await this.link.ask(Kind.subscribe, { scope, proof, heads: [] });
          if (sub.kind !== Kind.ok) {
            this.subscribed.delete(scope);
            return;
          }
          const answer = await this.link.ask(Kind.pull, { scope, proof, heads: this.world.heads(scope) });
          if (answer.kind === Kind.ops) this.world.receiveWire(answer.body);
        }),
        ...lists.map(async ([container, reader]) => {
          const before = new Set(this.world.heldScopes());
          const answer = await this.link.ask(Kind.items, { scope: container, proof: this.world.proveSession(reader.key), n: ITEMS_PER_FETCH });
          if (answer.kind === Kind.ops && this.world.receiveWire(answer.body) > 0) this.subscribeNewItems(before);
        }),
      ]);
    } catch (e) {
      // Lost again mid-way: the next reconnect resumes from the start.
      if (!(e instanceof LinkError)) throw e;
    }
    this.changed();
  }

  heldOfKind(kind: string): string[] {
    return this.world.heldOfKind(kind).filter((id) => !this.refusedHere.has(id));
  }

  /** Held scopes that relate to `id` now, by `rel` if given, but for items the core refused here. */
  relatedTo(id: string, rel?: string): string[] {
    return this.world.relatedTo(id, rel).filter((s) => !this.refusedHere.has(s));
  }

  /** Called after anything changes in this replica, from here or arriving. */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  /** Called with a scope's id when a signal of it arrives or is made here. Signals aren't changes to the replica, so `onChange` doesn't hear them. */
  onSignal(fn: (scope: string) => void): () => void {
    this.signalListeners.add(fn);
    return () => this.signalListeners.delete(fn);
  }

  private signalled(scope: string): void {
    for (const fn of this.signalListeners) fn(scope);
  }

  // --- Signals ---------------------------------------------------------------------------------

  /**
   * Signs a signal of `scope` as `who` and sends it to the relay, which hands it to the scope's
   * readers that subscribed. A relay older than version 3 can't carry it, so then it stays here.
   */
  signal(who: Identity, scope: string, payload: JsonObject): void {
    this.world.signal(who, scope, payload);
    const mine = this.world.liveSignals(scope).filter((s) => s.key === who.key && s.as === (who.as ?? null)).at(-1);
    if (mine !== undefined && this.protocol >= 3) this.link.sendNow(Kind.signal, {}, signalBody(mine));
    this.signalled(scope);
  }

  /**
   * The live signals of `scope` as `reader` may read them, oldest first. The first time a scope is
   * asked on a connection, what the relay holds of it is asked too, since only signals made after
   * subscribing are forwarded.
   */
  async signals(scope: string, reader: Identity): Promise<Signal[]> {
    const proof = this.world.proveSession(reader.key);
    if (this.protocol >= 3 && !this.signalsAsked.has(scope)) {
      this.signalsAsked.add(scope);
      try {
        const answer = await this.ask(Kind.signals, { scope, proof });
        if (answer.kind === Kind.signals) for (const s of signalsOf(answer.body)) this.world.receiveSignal(s);
      } catch (e) {
        this.signalsAsked.delete(scope);
        if (!(e instanceof LinkError || e instanceof ProtocolError)) throw e;
      }
    }
    return this.world.holds(scope) && this.world.canRead(scope, proof) ? this.world.liveSignals(scope) : [];
  }

  private forwarded(m: Message): void {
    if (m.kind === Kind.signal) {
      const s = signalOf(m.body);
      if (this.world.receiveSignal(s)) this.signalled(s.scope);
      return;
    }
    const before = new Set(this.world.heldScopes());
    const opened = new Set(this.world.opened());
    if (this.world.receiveWire(m.body) > 0) {
      this.subscribeNewItems(before);
      this.changed();
      void this.pullPinned(opened);
    }
  }

  /**
   * What arriving ops pin and this replica hasn't fetched (a new author's being, the scope a role is
   * held in), fetched as a fetch would, so what arrived can be judged and its author shown by the
   * profiles born in it. As the reader of the first subscription, since a forward doesn't say which
   * subscription it answers.
   */
  private async pullPinned(before: Set<string>): Promise<void> {
    const fresh = this.world.opened().filter((s) => !before.has(s) && !this.world.holds(s));
    const [reader] = this.subscribed.values();
    if (fresh.length === 0 || reader === undefined) return;
    try {
      for (const s of fresh) if ((await this.pullOne(s, reader)) && this.world.state(s)?.kind === "being") await this.pullItems(s, reader, 1);
    } catch (e) {
      if (!(e instanceof LinkError)) throw e;
    }
    this.changed();
  }

  /** Items that arrived in a subscribed container get subscribed to as that container's reader, so what's born in them arrives too. */
  private subscribeNewItems(before: Set<string>): void {
    const fresh = this.world.heldScopes().filter((s) => !before.has(s));
    for (const [container, reader] of [...this.subscribed]) {
      const items = new Set(this.world.newestIn(container, ITEMS_PER_FETCH));
      for (const s of fresh) if (items.has(s) && !this.subscribed.has(s)) this.subscribe(s, reader);
    }
  }

  private send(kind: Kind, header: Header, body: Uint8Array = new Uint8Array()): void {
    this.link.send(kind, header, body);
  }

  private ask(kind: Kind, header: Header): Promise<Message> {
    return this.link.ask(kind, header);
  }

  /** Resolves once the relay has taken everything this device sent it. */
  async settle(): Promise<void> {
    const m = await this.ask(Kind.sync, {});
    if (m.kind !== Kind.ok) throw new ProtocolError(`unexpected answer ${String(m.kind)} to a sync`);
  }

  // --- Beings ----------------------------------------------------------------------------------

  makeBeing(name: string): Identity {
    const who = this.world.makeBeing(this.world.newKey(), name);
    this.beings.set(beingOf(who), who);
    this.pushAll(beingOf(who));
    const inbox = this.world.inboxOf(beingOf(who));
    if (inbox !== undefined) this.pushAll(inbox);
    this.changed();
    return who;
  }

  identity(being: string): Identity {
    const who = this.beings.get(being);
    if (!who) throw new DeviceError(`${this.name} holds no key for ${being}`);
    return who;
  }

  // --- Reading from the relay --------------------------------------------------------------------

  /**
   * Fetch a scope as `reader`, the newest items born in it to `depth` levels (a chat's messages, a
   * post's replies and reactions), and whatever those pin that this replica hasn't fetched yet;
   * subscribe to each. False if the relay refused the scope itself.
   */
  async fetch(scope: string, reader: Identity, depth = 2): Promise<boolean> {
    const before = new Set(this.world.opened());
    const ok = await this.pullOne(scope, reader);
    if (ok) await this.pullItems(scope, reader, depth);
    // Pulling opens what the ops pin; those are fetched too, once each.
    const seen = new Set([scope]);
    for (;;) {
      const fresh = this.world.opened().filter((s) => !before.has(s) && !seen.has(s));
      if (fresh.length === 0) break;
      for (const s of fresh) {
        seen.add(s);
        await this.pullOne(s, reader);
      }
    }
    this.changed();
    return ok;
  }

  private async pullItems(container: string, reader: Identity, depth: number): Promise<void> {
    if (depth <= 0) return;
    const answer = await this.ask(Kind.items, { scope: container, proof: this.world.proveSession(reader.key), n: ITEMS_PER_FETCH });
    if (answer.kind !== Kind.ops) return;
    this.listed.set(container, reader);
    this.world.receiveWire(answer.body);
    for (const item of this.world.newestIn(container, ITEMS_PER_FETCH)) {
      if (!this.subscribed.has(item)) this.subscribe(item, reader);
      await this.pullItems(item, reader, depth - 1);
    }
  }

  /**
   * The page of `container`'s items after `after` (newest first), as `reader`, fetched from the
   * relay and read from this replica. A version 1 relay can't page, so past its newest items this
   * gives only what the replica already holds. A full page always has a `next`, since only the relay
   * knows whether older items exist; the page after the last is empty.
   */
  async page(container: string, reader: Identity, after: string | undefined, n: number): Promise<Page> {
    const header: Header = { scope: container, proof: this.world.proveSession(reader.key), n };
    if (after !== undefined && this.protocol >= 2) header.after = after;
    if (after === undefined || this.protocol >= 2) {
      // The cursor is where this replica's own listing starts from, so a cursor not held here (a jump) is fetched too.
      if (after !== undefined && !this.world.holds(after)) await this.pullOne(after, reader);
      const answer = await this.ask(Kind.items, header);
      if (answer.kind === Kind.ops && this.world.receiveWire(answer.body) > 0) this.changed();
    }
    const got = newestAfter(this.world, container, after, n, (id) => !this.refusedHere.has(id) && this.world.belongsIn(id) === true);
    return got.ids.length === n && this.protocol >= 2 ? { ids: got.ids, next: got.ids.at(-1) ?? null } : got;
  }

  private async pullOne(scope: string, reader: Identity): Promise<boolean> {
    this.world.open(scope);
    const proof = this.world.proveSession(reader.key);
    const answer = await this.ask(Kind.pull, { scope, proof, heads: this.world.heads(scope) });
    if (answer.kind === Kind.denied) return false;
    if (answer.kind !== Kind.ops) throw new ProtocolError(`unexpected answer ${String(answer.kind)} to a pull`);
    this.world.receiveWire(answer.body);
    if (!this.subscribed.has(scope)) {
      const sub = await this.ask(Kind.subscribe, { scope, proof, heads: [] });
      if (sub.kind === Kind.ok) this.subscribed.set(scope, reader);
    }
    return true;
  }

  /** Bring every held scope up to date as `reader`; what a device does when it comes back online. */
  async refresh(reader: Identity): Promise<void> {
    for (const scope of this.world.opened()) await this.pullOne(scope, reader);
    this.changed();
  }

  /** Take the genesis of a scope this device may not be able to read, which is enough to write to it. */
  async peek(scope: string): Promise<boolean> {
    if (this.world.holds(scope)) return true;
    const answer = await this.ask(Kind.peek, { scope });
    if (answer.kind !== Kind.ops) return false;
    this.world.receiveWire(answer.body);
    return this.world.holds(scope);
  }

  /** Fetch the blobs attached to a scope that this replica lacks, as `reader`. */
  async fetchBlobs(scope: string, reader: Identity): Promise<void> {
    const proof = this.world.proveSession(reader.key);
    for (const hash of this.world.state(scope)?.attached ?? []) {
      if (this.world.serveBlob(hash, scope, proof) !== undefined) continue;
      const answer = await this.ask(Kind.getBlob, { scope, hash, proof });
      if (answer.kind === Kind.ops && !this.world.takeBlob(hash, answer.body)) throw new DeviceError(`blob ${hash} from the relay didn't match its hash`);
    }
  }

  // --- Writing -----------------------------------------------------------------------------------

  /** Send a whole scope as held. Only for scopes born here, where that is just their genesis and what followed. */
  private pushAll(scope: string, header: Header = {}): void {
    this.send(Kind.push, header, this.world.opsOfWire(scope));
  }

  /** Send what `who` added to `scope` since `before`. */
  private pushSince(scope: string, before: string[], who: Identity): void {
    const wire = this.world.serveSinceWire(scope, this.world.proveSession(who.key), before);
    // A writer that can't read the scope here can't be served its own new ops; send everything held.
    this.send(Kind.push, {}, wire ?? this.world.opsOfWire(scope));
  }

  /**
   * Make a thing. With `in`, it's born in that container in the same op, and sent only if the core
   * says it belongs there. `timedGrants` (grants with `until`) are made on it before anything is sent.
   */
  create(who: Identity, kind: string, args: JsonObject = {}, timedGrants: JsonObject[] = []): Made {
    const container = typeof args.in === "string" ? args.in : undefined;
    if (container !== undefined && !this.world.holds(container)) return { ok: false, reason: `${this.name} doesn't hold the container` };
    this.afterLastItem();
    const id = this.world.create(who, kind, args);
    this.lastItemAt = Date.now();
    if (container !== undefined) {
      const belongs = this.world.belongsIn(id);
      if (belongs !== true) {
        this.refusedHere.add(id);
        return { ok: false, reason: belongs === false ? "you can't put things in there" : "can't tell yet whether it may go in there" };
      }
    }
    // The core ignores `until` on grants made at genesis, so timed grants are ops of their own, sent with the genesis.
    for (const g of timedGrants) this.world.act(who, id, "grant", g);
    this.pushAll(id, container === undefined ? {} : { item: id, in: container });
    this.subscribe(id, who);
    this.changed();
    return { ok: true, id };
  }

  /**
   * Items order by the time their op claims (in ms) and then by id, so two made here in the same
   * millisecond would come out in either order. Waiting out the millisecond keeps a device's items
   * in the order it made them; it costs at most a millisecond per item.
   */
  private afterLastItem(): void {
    while (Date.now() <= this.lastItemAt) {
      // the clock moves within a millisecond
    }
  }

  /**
   * Subscriptions name no held scopes: the core takes them to skip sending what the subscriber holds,
   * but listing every held scope on every subscribe made fetching n items cost n × held. The relay
   * may now send a pinned scope the device holds; receiving it again changes nothing.
   */
  private subscribe(scope: string, who: Identity): void {
    this.subscribed.set(scope, who);
    void this.ask(Kind.subscribe, { scope, proof: this.world.proveSession(who.key), heads: [] })
      .then((m) => {
        if (m.kind !== Kind.ok) this.subscribed.delete(scope);
      })
      .catch((e: unknown) => {
        this.subscribed.delete(scope);
        console.error(`${this.name}: subscribing to ${scope} failed:`, e instanceof Error ? e.message : e);
      });
  }

  /** Make one op on `scope` and send it. Returns the op id; whether it took effect is in the scope's state. */
  act(who: Identity, scope: string, verb: string, args: JsonObject = {}): string {
    return this.writing(who, scope, () => this.world.act(who, scope, verb, args));
  }

  /**
   * Replaces `deleteCount` UTF-16 code units at `index` of a text prop with `insert`, as a Loro text
   * edit, which merges with concurrent ones. The core counts positions in code points, and edits only
   * a prop already held as a Loro text; a text a thing was made with is a plain value until its
   * first edit, which makes the Loro text from the edited value. Two first edits made concurrently
   * on a plain value both insert their whole text.
   */
  editText(who: Identity, scope: string, prop: string, index: number, deleteCount: number, insert: string): string {
    const now = this.world.state(scope)?.props[prop];
    const text = typeof now === "string" ? now : "";
    if (index + deleteCount > text.length) throw new DeviceError(`that edit runs past the end of ${prop}`);
    if (this.world.loroSnapshot(scope, prop) == null && text !== "") {
      const edited = text.slice(0, index) + insert + text.slice(index + deleteCount);
      return this.writing(who, scope, () => this.world.editText(who, scope, prop, 0, 0, edited));
    }
    return this.writing(who, scope, () => this.world.editText(who, scope, prop, codePoints(text.slice(0, index)), codePoints(text.slice(index, index + deleteCount)), insert));
  }

  changeLoro(who: Identity, scope: string, prop: string, changes: LoroChange[]): string {
    return this.writing(who, scope, () => this.world.changeLoro(who, scope, prop, changes));
  }

  /** Attach bytes to `scope` as `prop` and send both the op and the blob. */
  attach(who: Identity, scope: string, prop: string, bytes: Uint8Array, type: string): string {
    const had = new Set(this.world.state(scope)?.attached ?? []);
    const op = this.writing(who, scope, () => this.world.attach(who, scope, prop, bytes, type));
    const proof = this.world.proveSession(who.key);
    for (const hash of this.world.state(scope)?.attached ?? []) {
      if (had.has(hash)) continue;
      const stored = this.world.serveBlob(hash, scope, proof);
      if (stored !== undefined) this.send(Kind.blob, { hash }, stored);
    }
    return op;
  }

  linkPersonas(a: Identity, b: Identity, readers: string[]): string {
    const links = this.world.makeLinks(a, b, readers);
    this.pushAll(links);
    this.changed();
    return links;
  }

  async invite(who: Identity, target: string, recipient: string, roles: string[]): Promise<void> {
    const inbox = this.world.inboxOf(recipient);
    if (inbox === undefined) throw new DeviceError(`${this.name} doesn't hold ${recipient}, so can't find their inbox`);
    if (!(await this.peek(inbox))) throw new DeviceError(`the relay doesn't have ${recipient}'s inbox`);
    const before = this.world.heads(inbox);
    this.world.invite(who, target, recipient, roles);
    this.pushSince(inbox, before, who);
    this.pushSince(target, [], who);
    this.changed();
  }

  private writing(who: Identity, scope: string, make: () => string): string {
    if (!this.world.holds(scope)) throw new DeviceError(`${this.name} doesn't hold ${scope}`);
    const before = this.world.heads(scope);
    const op = make();
    this.pushSince(scope, before, who);
    this.changed();
    return op;
  }

  // --- Meeting directly ----------------------------------------------------------------------------

  /**
   * Two devices sync with each other without the relay, each pulling as the given being, until
   * neither has anything new for the other.
   */
  meet(other: Device, mine: Identity, theirs: Identity): number {
    let total = 0;
    for (;;) {
      const moved = this.world.syncFrom(other.world, mine.key) + other.world.syncFrom(this.world, theirs.key);
      total += moved;
      if (moved === 0) break;
    }
    this.changed();
    other.changed();
    return total;
  }
}

export function beingOf(who: Identity): string {
  if (typeof who.as !== "string") throw new DeviceError("an identity without a being");
  return who.as;
}

/** How many Unicode code points a string has: a surrogate pair is one. */
function codePoints(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++, n++) {
    const c = s.charCodeAt(i);
    const next = s.charCodeAt(i + 1);
    if (c >= 0xd800 && c <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) i++;
  }
  return n;
}
