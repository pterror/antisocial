/**
 * A device's connection to a relay, kept across the relay going away: it reconnects with backoff,
 * agrees the protocol version again on every connection (the relay may have changed version in
 * between), and sends again whatever the relay hasn't confirmed taking.
 *
 * Invariants:
 * - Everything passed to `send` reaches the relay at least once, in order, as long as the link is
 *   open. Each is kept until a later `sync` is answered, and sent again on the next connection if
 *   it wasn't. The relay takes ops idempotently, so a repeat changes nothing.
 * - A question passed to `ask` is answered on some connection, or rejected: by `close`, or when a
 *   reconnection agrees a protocol older than the one the question was built for.
 * - The version is lowered to 1 only on what a version 1 relay says to `hello`: it closes the
 *   connection as a policy violation (1008). Any other close is a lost connection, and is retried.
 */
import { decode, encode, Kind, ProtocolError, type Header, type Message } from "./protocol.ts";

export class LinkError extends Error {}

/** The close code a version 1 relay answers `hello` with (an unknown kind is a protocol error to it). */
const V1_REFUSAL = 1008;

/** What a link tells the device it serves. */
export interface LinkNeeds {
  /** A message the relay sent unasked (a forward, a signal). */
  unasked(m: Message): void;
  /** A connection after the first is up: the protocol is agreed and unconfirmed sends are sent again. */
  resumed(): void;
}

export interface Backoff {
  /** Milliseconds before the first retry; doubles per failure up to `max`. */
  min: number;
  max: number;
}

interface Question {
  kind: Kind;
  header: Header;
  /** The protocol version the header was built for. */
  protocol: number;
  resolve(m: Message): void;
  reject(e: Error): void;
}

interface Sent {
  seq: number;
  kind: Kind;
  header: Header;
  body: Uint8Array;
}

export class Link {
  private ws: WebSocket | null = null;
  private url = "";
  private closing = false;
  private nextId = 1;
  private readonly questions = new Map<number, Question>();
  /** Sent, and not yet confirmed by an answered `sync` asked after them. */
  private unconfirmed: Sent[] = [];
  private nextSeq = 0;
  private confirming = false;
  private everConnected = false;
  /** The protocol version agreed on the current (or last) connection. */
  protocol = 1;

  constructor(
    private readonly name: string,
    /** The newest protocol version to speak. */
    private readonly speaks: number,
    private readonly needs: LinkNeeds,
    private readonly backoff: Backoff = { min: 100, max: 10_000 },
  ) {}

  get connected(): boolean {
    return this.ws !== null;
  }

  /** The first connection. Rejects if the relay can't be reached; after that, the link reconnects by itself. */
  async connect(url: string): Promise<void> {
    this.url = url;
    this.closing = false;
    await this.dial();
  }

  close(): void {
    this.closing = true;
    const ws = this.ws;
    this.ws = null;
    ws?.close();
    for (const q of this.questions.values()) q.reject(new LinkError(`${this.name} closed its link to the relay`));
    this.questions.clear();
  }

  send(kind: Kind, header: Header, body: Uint8Array = new Uint8Array()): void {
    this.unconfirmed.push({ seq: this.nextSeq++, kind, header, body });
    this.ws?.send(encode({ kind, id: 0, header, body }));
    this.confirmSoon();
  }

  /** Sends on the current connection only, if there is one: for what is worth nothing late (a signal). */
  sendNow(kind: Kind, header: Header, body: Uint8Array): void {
    this.ws?.send(encode({ kind, id: 0, header, body }));
  }

  ask(kind: Kind, header: Header): Promise<Message> {
    if (this.closing) return Promise.reject(new LinkError(`${this.name} closed its link to the relay`));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.questions.set(id, { kind, header, protocol: this.protocol, resolve, reject });
      this.ws?.send(encode({ kind, id, header, body: new Uint8Array() }));
    });
  }

  private confirmSoon(): void {
    if (this.confirming) return;
    this.confirming = true;
    queueMicrotask(() => {
      this.confirming = false;
      const last = this.unconfirmed.at(-1)?.seq;
      if (last === undefined) return;
      this.ask(Kind.sync, {}).then(
        (m) => {
          if (m.kind === Kind.ok) this.unconfirmed = this.unconfirmed.filter((s) => s.seq > last);
        },
        () => undefined,
      );
    });
  }

  private async open(): Promise<WebSocket> {
    const ws = new WebSocket(this.url);
    ws.binaryType = "arraybuffer";
    await new Promise<void>((resolve, reject) => {
      ws.onopen = () => {
        resolve();
      };
      ws.onerror = () => {
        reject(new LinkError(`${this.name} couldn't reach the relay at ${this.url}`));
      };
    });
    return ws;
  }

  /** Answers `hello` with the agreed version, or the close code if the relay closed instead. */
  private hello(ws: WebSocket): Promise<{ v: number } | { closed: number }> {
    return new Promise((resolve) => {
      ws.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        try {
          const m = decode(new Uint8Array(event.data));
          if (m.kind === Kind.ok && m.id === 0) resolve({ v: Math.min(this.speaks, m.header.v ?? 1) });
        } catch {
          // Nothing else is asked on this socket yet, so nothing else is expected.
        }
      };
      ws.onclose = (event) => {
        resolve({ closed: event.code });
      };
      ws.send(encode({ kind: Kind.hello, id: 0, header: { v: this.speaks }, body: new Uint8Array() }));
    });
  }

  private async dial(): Promise<void> {
    let ws = await this.open();
    let protocol = 1;
    if (this.speaks >= 2) {
      const said = await this.hello(ws);
      if ("v" in said) protocol = said.v;
      else if (said.closed === V1_REFUSAL) ws = await this.open();
      else throw new LinkError(`${this.name} lost the relay while agreeing a version (close ${String(said.closed)})`);
    }
    if (this.closing) {
      ws.close();
      return;
    }
    if (ws.readyState !== WebSocket.OPEN) throw new LinkError(`${this.name} lost the relay while connecting`);
    ws.onmessage = (event: MessageEvent<ArrayBuffer>) => {
      this.take(new Uint8Array(event.data));
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (!this.closing) void this.redial();
    };
    const resuming = this.everConnected;
    this.everConnected = true;
    this.ws = ws;
    this.protocol = protocol;
    for (const s of this.unconfirmed) ws.send(encode({ kind: s.kind, id: 0, header: s.header, body: s.body }));
    for (const [id, q] of [...this.questions]) {
      if (q.protocol > protocol) {
        this.questions.delete(id);
        q.reject(new LinkError(`${this.name}'s relay now speaks version ${String(protocol)}, older than this question needs`));
      } else ws.send(encode({ kind: q.kind, id, header: q.header, body: new Uint8Array() }));
    }
    this.confirmSoon();
    if (resuming) this.needs.resumed();
  }

  private async redial(): Promise<void> {
    let delay = this.backoff.min;
    while (!this.closing && this.ws === null) {
      await new Promise((r) => setTimeout(r, delay * (0.5 + Math.random() / 2)));
      try {
        await this.dial();
        return;
      } catch (e) {
        if (!(e instanceof LinkError)) throw e;
      }
      delay = Math.min(delay * 2, this.backoff.max);
    }
  }

  private take(bytes: Uint8Array): void {
    let m: Message;
    try {
      m = decode(bytes);
    } catch (e) {
      console.error(`${this.name}: dropping a malformed message from the relay:`, e instanceof Error ? e.message : e);
      return;
    }
    if (m.kind === Kind.forward || (m.kind === Kind.signal && m.id === 0)) {
      this.needs.unasked(m);
      return;
    }
    const q = this.questions.get(m.id);
    if (!q) return;
    this.questions.delete(m.id);
    if (m.kind === Kind.unsupported) q.reject(new ProtocolError("the relay doesn't support that request"));
    else q.resolve(m);
  }
}
