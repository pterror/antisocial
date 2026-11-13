/**
 * A device: one replica of the world (a phone, a laptop) holding the keys of whoever uses it, and a
 * connection to a relay. Every write goes through here, so whatever a device makes reaches the relay
 * as ops; every read is of this replica only.
 *
 * Which being a device reads as matters: a pull proves read access with that being's key, so a
 * device holding two personas fetches as one or the other, never as both at once.
 */
import { World, type Identity } from "./core.ts";
import { decode, encode, Kind, ProtocolError, type Header, type Message } from "./protocol.ts";

type JsonObject = Parameters<World["create"]>[2];
type LoroChange = Parameters<World["changeLoro"]>[3][number];

export class DeviceError extends Error {}

export class Device {
  readonly world: World;
  private ws: WebSocket | null = null;
  private readonly waiting = new Map<number, { resolve: (m: Message) => void; reject: (e: Error) => void }>();
  private nextId = 1;
  private readonly subscribed = new Set<string>();
  private readonly listeners = new Set<() => void>();
  /** Beings whose keys this device holds, by being id. */
  readonly beings = new Map<string, Identity>();

  constructor(readonly name: string) {
    this.world = new World(name);
  }

  async connect(url: string): Promise<void> {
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
      if (this.world.receiveWire(m.body) > 0) this.changed();
      return;
    }
    const w = this.waiting.get(m.id);
    if (!w) return;
    this.waiting.delete(m.id);
    w.resolve(m);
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
   * Fetch a scope as `reader`, then whatever it pins that this replica hasn't fetched yet, and
   * subscribe to each. False if the relay refused the scope itself.
   */
  async fetch(scope: string, reader: Identity): Promise<boolean> {
    const before = new Set(this.world.opened());
    const ok = await this.pullOne(scope, reader);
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

  private async pullOne(scope: string, reader: Identity): Promise<boolean> {
    this.world.open(scope);
    const proof = this.world.proveSession(reader.key);
    const answer = await this.ask(Kind.pull, { scope, proof, heads: this.world.heads(scope) });
    if (answer.kind === Kind.denied) return false;
    if (answer.kind !== Kind.ops) throw new ProtocolError(`unexpected answer ${String(answer.kind)} to a pull`);
    this.world.receiveWire(answer.body);
    if (!this.subscribed.has(scope)) {
      const sub = await this.ask(Kind.subscribe, { scope, proof, heads: this.world.heldScopes() });
      if (sub.kind === Kind.ok) this.subscribed.add(scope);
    }
    return true;
  }

  /** Bring every held scope up to date as `reader`; what a device does when it comes back online. */
  async refresh(reader: Identity): Promise<void> {
    for (const scope of this.world.opened()) await this.pullOne(scope, reader);
    this.changed();
  }

  // --- Writing -----------------------------------------------------------------------------------

  /** Send a whole scope as held. Only for scopes born here, where that is just their genesis and what followed. */
  private pushAll(scope: string): void {
    this.send(Kind.push, {}, this.world.opsOfWire(scope));
  }

  /** Send what `who` added to `scope` since `before`. */
  private pushSince(scope: string, before: string[], who: Identity): void {
    const wire = this.world.serveSinceWire(scope, this.world.proveSession(who.key), before);
    // A writer that can't read the scope here can't be served its own new ops; send everything held.
    this.send(Kind.push, {}, wire ?? this.world.opsOfWire(scope));
  }

  create(who: Identity, kind: string, args: JsonObject = {}): string {
    const id = this.world.create(who, kind, args);
    this.pushAll(id);
    this.subscribe(id, who);
    this.changed();
    return id;
  }

  private subscribe(scope: string, who: Identity): void {
    void this.ask(Kind.subscribe, { scope, proof: this.world.proveSession(who.key), heads: this.world.heldScopes() })
      .then((m) => {
        if (m.kind === Kind.ok) this.subscribed.add(scope);
      })
      .catch((e: unknown) => {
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

  linkPersonas(a: Identity, b: Identity, readers: string[]): string {
    const links = this.world.makeLinks(a, b, readers);
    this.pushAll(links);
    this.changed();
    return links;
  }

  invite(who: Identity, target: string, recipient: string, roles: string[]): void {
    const inbox = this.world.inboxOf(recipient);
    if (inbox === undefined) throw new DeviceError(`${this.name} doesn't hold ${recipient}'s inbox`);
    const before = this.world.heads(inbox);
    this.world.invite(who, target, recipient, roles);
    this.pushSince(inbox, before, who);
    this.pushAll(target);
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
