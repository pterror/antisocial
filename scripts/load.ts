/**
 * Load generators: worlds at the sizes the platforms reach, made by many authors on a loader replica
 * and pushed to a relay over the real protocol in bulk. What they make is what the generic actions
 * make (`say`, `mark`, `make` with `in`), with the same grants, so views and fetches treat it like
 * anything a person made.
 */
import { World, type Identity } from "../src/core.ts";
import { beingOf, type JsonObject } from "../src/device.ts";
import { encode, Kind } from "../src/protocol.ts";

/** Ops pushed per relay message. */
const CHUNK = 2000;

export class Loader {
  readonly world = new World("loader");
  private ws: WebSocket | null = null;
  private nextId = 1;
  private readonly waiting = new Map<number, () => void>();
  /** Scopes made here and not yet pushed, in the order made. */
  private pending: string[] = [];

  async connect(url: string): Promise<void> {
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => {
        resolve();
      };
      ws.onerror = () => {
        reject(new Error(`loader couldn't reach ${url}`));
      };
    });
    ws.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      const id = new DataView(event.data).getUint32(1, true);
      this.waiting.get(id)?.();
      this.waiting.delete(id);
    };
    this.ws = ws;
  }

  close(): void {
    this.ws?.close();
  }

  being(name: string): Identity {
    const who = this.world.makeBeing(this.world.newKey(), name);
    this.pending.push(beingOf(who));
    return who;
  }

  /** A thing as `make` makes it: readers, writers, `read@related:contains`, born `in` a container if given. */
  make(who: Identity, kind: string, o: { in?: string; props?: JsonObject; readers?: string[]; writers?: string[]; relations?: { rel: string; to: string }[] }): string {
    const grants: JsonObject[] = [
      ...(o.readers ?? []).map((principal) => ({ principal, role: "read" })),
      { principal: "read@related:contains", role: "read" },
      ...(o.writers ?? []).map((principal) => ({ principal, role: "write" })),
    ];
    const args: JsonObject = { props: o.props ?? {}, grants, relations: o.relations ?? [] };
    if (o.in !== undefined) args.in = o.in;
    const id = this.world.create(who, kind, args);
    this.pending.push(id);
    return id;
  }

  relate(who: Identity, scope: string, rel: string, to: string): void {
    this.world.act(who, scope, "relate", { rel, to });
    if (!this.pending.includes(scope)) this.pending.push(scope);
  }

  /** Push one item's ops naming the container it was born in, so the relay forwards it to that container's subscribers. */
  pushItem(item: string, container: string): void {
    if (!this.ws) throw new Error("loader isn't connected");
    this.ws.send(encode({ kind: Kind.push, id: 0, header: { item, in: container }, body: this.world.opsOfWire(item) }));
    this.pending = this.pending.filter((p) => p !== item);
  }

  /** Push everything made since the last push, in chunks, and wait until the relay has taken it. Returns ops pushed. */
  async push(): Promise<number> {
    const ws = this.ws;
    if (!ws) throw new Error("loader isn't connected");
    let ops = 0;
    let parts: Uint8Array[] = [];
    let inChunk = 0;
    const flush = () => {
      if (parts.length === 0) return;
      const body = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
      let at = 0;
      for (const p of parts) {
        body.set(p, at);
        at += p.length;
      }
      ws.send(encode({ kind: Kind.push, id: 0, header: {}, body }));
      parts = [];
      inChunk = 0;
    };
    for (const scope of this.pending) {
      const wire = this.world.opsOfWire(scope);
      parts.push(wire);
      const n = countFrames(wire);
      ops += n;
      inChunk += n;
      if (inChunk >= CHUNK) flush();
    }
    flush();
    this.pending = [];
    const id = this.nextId++;
    await new Promise<void>((resolve) => {
      this.waiting.set(id, resolve);
      ws.send(encode({ kind: Kind.sync, id, header: {}, body: new Uint8Array() }));
    });
    return ops;
  }
}

function countFrames(wire: Uint8Array): number {
  const view = new DataView(wire.buffer, wire.byteOffset, wire.byteLength);
  let n = 0;
  for (let at = 0; at < wire.length; at += 4 + view.getUint32(at, true)) n++;
  return n;
}

/** `authors` beings, the cast of a big space. */
export function cast(l: Loader, authors: number): Identity[] {
  return Array.from({ length: authors }, (_, i) => l.being(`member${String(i)}`));
}

/** A public channel with `n` messages by `authors` round-robin: a big server's busiest channel. */
export function channel(l: Loader, people: Identity[], n: number): string {
  const [owner] = people;
  if (!owner) throw new Error("a channel needs someone");
  const chan = l.make(owner, "place.chat", { props: { name: "general" }, readers: ["*"], writers: ["*"] });
  for (let i = 0; i < n; i++) {
    const who = people[i % people.length] ?? owner;
    l.make(who, "message", { in: chan, props: { text: `message ${String(i)}` }, readers: [`read@${chan}`] });
  }
  return chan;
}

/** One post with `likes` likes, one per author: a big account's post. */
export function likedPost(l: Loader, people: Identity[], likes: number): string {
  const [owner] = people;
  if (!owner) throw new Error("a post needs someone");
  const outbox = l.make(owner, "place.chat", { props: { name: "posts" }, readers: ["*"], writers: ["*"] });
  const post = l.make(owner, "message", { in: outbox, props: { text: "a post" }, readers: [`read@${outbox}`], writers: [`write@${outbox}`] });
  for (let i = 0; i < likes; i++) l.make(people[i % people.length] ?? owner, "mark", { in: post, props: { like: 1 }, readers: [`read@${post}`] });
  return post;
}

/** A vault of `pages` pages, each linking to the next `links` pages. */
export function vault(l: Loader, owner: Identity, pages: number, links: number): string {
  const root = l.make(owner, "vault", { props: { name: "vault" }, readers: ["*"], writers: [beingOf(owner)] });
  const ids: string[] = [];
  for (let i = 0; i < pages; i++) ids.push(l.make(owner, "page", { in: root, props: { title: `page ${String(i)}` }, readers: [`read@${root}`] }));
  for (let i = 0; i < pages; i++) {
    const from = ids[i];
    if (from === undefined) continue;
    for (let k = 1; k <= links; k++) {
      const to = ids[(i + k) % pages];
      if (to !== undefined) l.relate(owner, from, "links", to);
    }
  }
  return root;
}
