/** A WebSocket that comes back: waiting longer each time, by a random part of it, and at once when the server says it's only stopping. */
import type { Hello, Json } from "./protocol.ts";

/** The part of a WebSocket that's used, so a program can bring its own (with a token, say). */
export interface Socket {
  send(text: string): void;
  close(): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  onclose: ((e: { code: number }) => void) | null;
}

/** `ended`: the session is over, and connecting again won't help. */
export type Status = "connecting" | "live" | "offline" | "ended";

export interface ConnectionOptions {
  socket: () => Socket;
  /** Whether somebody is still signed in as this person, asked when the server says the session is over. */
  signedIn: () => Promise<boolean>;
  hello: (h: Hello) => void;
  message: (m: Record<string, Json>) => void;
  status: (s: Status) => void;
}

const FIRST_MS = 500;
const LONGEST_MS = 30_000;
const STOPPING = 1012;
const NOT_THEIRS = 1008;

export class Connection {
  status: Status = "connecting";
  private socket: Socket | null = null;
  private greeted = false;
  private tries = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private beat: ReturnType<typeof setInterval> | undefined;
  /** When anything last came, in ms. */
  private heard = 0;
  private done = false;

  constructor(private readonly o: ConnectionOptions) {
    this.connect();
  }

  send(m: unknown): boolean {
    if (this.socket === null || !this.greeted) return false;
    this.socket.send(JSON.stringify(m));
    return true;
  }

  /** Tries now rather than when it would have: the network is back, or somebody is looking. */
  wake(): void {
    if (this.done || this.socket !== null) return;
    this.tries = 0;
    this.connect();
  }

  /** The network is gone, as the system says; the socket may take minutes to notice. */
  lost(): void {
    this.drop();
    if (!this.done) this.again(FIRST_MS);
  }

  close(): void {
    this.done = true;
    this.drop();
    clearTimeout(this.retry);
  }

  private set(s: Status): void {
    if (this.status === s) return;
    this.status = s;
    this.o.status(s);
  }

  private drop(): void {
    const s = this.socket;
    this.socket = null;
    this.greeted = false;
    clearInterval(this.beat);
    if (s === null) return;
    s.onclose = s.onmessage = null;
    s.close();
  }

  private again(ms: number): void {
    this.set("offline");
    clearTimeout(this.retry);
    this.retry = setTimeout(() => { this.connect(); }, ms);
  }

  private connect(): void {
    clearTimeout(this.retry);
    if (this.status !== "offline") this.set("connecting");
    let s: Socket;
    try {
      s = this.o.socket();
    } catch {
      this.again(LONGEST_MS);
      return;
    }
    this.socket = s;
    s.onmessage = (e) => {
      this.heard = Date.now();
      const m = JSON.parse(String(e.data)) as Record<string, Json>;
      if ("hello" in m) {
        const hello = m.hello as unknown as Hello;
        this.tries = 0;
        this.greeted = true;
        this.beat = setInterval(() => {
          if (Date.now() - this.heard > 2 * hello.ping_every) this.lost();
          else this.send({ ping: 0 });
        }, hello.ping_every);
        this.set("live");
        this.o.hello(hello);
      } else if ("wrong" in m) console.error("the server didn't understand:", m.wrong);
      else if (!("pong" in m)) this.o.message(m);
    };
    s.onclose = (e) => {
      if (this.socket !== s) return;
      this.socket = null;
      const was = this.greeted;
      this.greeted = false;
      clearInterval(this.beat);
      if (this.done) return;
      const wait = Math.random() * Math.min(LONGEST_MS, FIRST_MS * 2 ** this.tries++);
      if (e.code === STOPPING && was) this.again(0);
      else if (e.code === NOT_THEIRS || !was) {
        // A refused connection looks like a lost one to a page, so the session is asked about there too.
        this.set("offline");
        this.o.signedIn().then((yes) => {
          if (this.done || this.socket !== null) return;
          if (yes) this.again(wait);
          else this.set("ended");
        }, () => { this.again(wait); });
      } else this.again(wait);
    };
  }
}
