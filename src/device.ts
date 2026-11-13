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
import { World, type Identity } from "./core.ts";
import { newestAfter, type Page } from "./paging.ts";
import { decode, encode, Kind, PROTOCOL, ProtocolError, type Header, type Message } from "./protocol.ts";

export type JsonObject = NonNullable<Parameters<World["create"]>[2]>;
export type LoroChange = Parameters<World["changeLoro"]>[3][number];

export class DeviceError extends Error {}

export type Made = { ok: true; id: string } | { ok: false; reason: string };

/**
 * What this replica holds, by kind, and how many held things relate to each thing, by relation.
 * Built in one pass over every held scope and kept until anything changes. The core keeps a reverse
 * index of relations and the kind of each scope but offers neither; see CORE-FINDINGS.
 */
export interface Catalogue {
  byKind: Map<string, string[]>;
  refs: Map<string, Record<string, number>>;
  /** Held scopes relating to each thing, by any relation. */
  from: Map<string, { scope: string; rel: string }[]>;
}

/** How many items a fetch asks for per container. */
const ITEMS_PER_FETCH = 200;

export class Device {
  readonly world: World;
  private ws: WebSocket | null = null;
  private readonly waiting = new Map<number, { resolve: (m: Message) => void; reject: (e: Error) => void }>();
  private nextId = 1;
  /** Scopes subscribed to at the relay, and as whom: new items in them are subscribed to as the same reader. */
  private readonly subscribed = new Map<string, Identity>();
  private readonly listeners = new Set<() => void>();
  /** Beings whose keys this device holds, by being id. */
  readonly beings = new Map<string, Identity>();
  /** Items made here that the core refused; held by this replica, never sent. */
  readonly refusedHere = new Set<string>();
  private lastItemAt = 0;
  private catalogued: Catalogue | null = null;
  /** The protocol version agreed with the relay. */
  protocol = 1;

  constructor(
    readonly name: string,
    /** The newest protocol version to speak, for testing against older relays. */
    private readonly speaks = PROTOCOL,
  ) {
    this.world = new World(name);
    this.listeners.add(() => {
      this.catalogued = null;
    });
  }

  /** Connect, and agree a protocol version: a relay that closes on `hello` is version 1, and is reconnected to as such. */
  async connect(url: string): Promise<void> {
    await this.open(url);
    if (this.speaks < 2) return;
    try {
      const answer = await this.ask(Kind.hello, { v: this.speaks });
      this.protocol = answer.kind === Kind.ok ? Math.min(this.speaks, answer.header.v ?? 1) : 1;
    } catch (e) {
      if (!(e instanceof DeviceError)) throw e;
      this.protocol = 1;
      await this.open(url);
    }
  }

  private async open(url: string): Promise<void> {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => {
        resolve();
      };
      ws.onerror = () => {
        reject(new DeviceError(`${this.name} couldn't reach the relay at ${url}`));
      };
    });
    ws.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      this.take(new Uint8Array(event.data));
    };
    ws.onclose = () => {
      this.ws = null;
      for (const w of this.waiting.values()) w.reject(new DeviceError(`${this.name} lost the relay`));
      this.waiting.clear();
    };
    this.ws = ws;
  }

  close(): void {
    this.ws?.close();
  }

  catalogue(): Catalogue {
    if (this.catalogued) return this.catalogued;
    const byKind = new Map<string, string[]>();
    const refs = new Map<string, Record<string, number>>();
    const from = new Map<string, { scope: string; rel: string }[]>();
    for (const id of this.world.heldScopes()) {
      if (this.refusedHere.has(id)) continue;
      const s = this.world.state(id);
      if (!s) continue;
      const list = byKind.get(s.kind) ?? [];
      list.push(id);
      byKind.set(s.kind, list);
      for (const r of s.relations) {
        const counts = refs.get(r.to) ?? {};
        counts[r.rel] = (counts[r.rel] ?? 0) + 1;
        refs.set(r.to, counts);
        const back = from.get(r.to) ?? [];
        back.push({ scope: id, rel: r.rel });
        from.set(r.to, back);
      }
    }
    this.catalogued = { byKind, refs, from };
    return this.catalogued;
  }

  heldOfKind(kind: string): string[] {
    return this.catalogue().byKind.get(kind) ?? [];
  }

  /** Called after anything changes in this replica, from here or arriving. */
  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private changed(): void {
    for (const fn of this.listeners) fn();
  }

  private take(bytes: Uint8Array): void {
    let m: Message;
    try {
      m = decode(bytes);
    } catch (e) {
      console.error(`${this.name}: dropping a malformed message from the relay:`, e instanceof Error ? e.message : e);
      return;
    }
    if (m.kind === Kind.forward) {
      const before = new Set(this.world.heldScopes());
      if (this.world.receiveWire(m.body) > 0) {
        this.subscribeNewItems(before);
        this.changed();
      }
      return;
    }
    if (m.kind === Kind.unsupported) {
      this.waiting.get(m.id)?.reject(new ProtocolError("the relay doesn't support that request"));
      this.waiting.delete(m.id);
      return;
    }
    const w = this.waiting.get(m.id);
    if (!w) return;
    this.waiting.delete(m.id);
    w.resolve(m);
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
    if (!this.ws) throw new DeviceError(`${this.name} isn't connected`);
    this.ws.send(encode({ kind, id: 0, header, body }));
  }

  private ask(kind: Kind, header: Header): Promise<Message> {
    const ws = this.ws;
    if (!ws) return Promise.reject(new DeviceError(`${this.name} isn't connected`));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      ws.send(encode({ kind, id, header, body: new Uint8Array() }));
    });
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

  editText(who: Identity, scope: string, prop: string, index: number, deleteCount: number, insert: string): string {
    return this.writing(who, scope, () => this.world.editText(who, scope, prop, index, deleteCount, insert));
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
