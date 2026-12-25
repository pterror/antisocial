/**
 * Files somebody gave to be sent, held here until the server has all of each. They're shown from
 * here meanwhile, and go on from where they got to after the connection was lost or the page was
 * loaded again.
 */
import { declare, hashOf, NotSent, showFromHere, tellOf, type AskFile } from "./files.ts";
import type { Item, Key, Refusal } from "./protocol.ts";
import { TooBig, type KeptFile, type Store } from "./store.ts";
import type { Expected } from "./view.ts";

/** How a file is doing, for whoever draws that. */
export interface FileState {
  readonly hash: string;
  /** What was made of it. */
  readonly things: readonly Key[];
  readonly name: string;
  readonly type: string;
  readonly size: number;
  /** How many bytes the server has, as far as is known. */
  readonly sent: number;
  readonly whole: boolean;
  /** Why the rest isn't being sent, until somebody asks for it again or the connection is made anew. */
  readonly failed: string | null;
  /** Whether trying again could help: it can't where the bytes are gone. */
  readonly here: boolean;
}

interface Held {
  hash: string;
  name: string;
  size: number;
  type: string;
  /** Null where a page that couldn't keep them was closed. */
  bytes: Blob | null;
  readonly made: Map<Key, Item>;
  /** Null while they're being written down, otherwise whether they are, or why not. */
  stored: true | "full" | "big" | "failed" | null;
  /** Whether the server knows of it, so that things can be made of it. */
  declared: boolean;
  /** Whether a thing was made of it, so it's to be sent also if nothing here waits for that. */
  used: boolean;
  sent: number;
  whole: boolean;
  refusal: Refusal | null;
  failed: string | null;
  /** Only another page has the bytes, which makes the thing then. */
  elsewhere: boolean;
  /** Telling the server of it didn't work so far. */
  late: boolean;
  going: boolean;
  readonly stop: AbortController;
  /** Lets other pages know no more that this one has the bytes. */
  release: (() => void) | null;
}

export interface HeldFilesOptions {
  person: Key;
  store: Store;
  ask: AskFile;
  live: () => boolean;
  /** Told when an act that waited for a file may go, or how one is doing is different. */
  changed: () => void;
  /** Told when there was no room for one even without the views that were written down, which are gone from there now. */
  full: () => void;
}

/** How many are sent at once: browsers have six connections for everything of a site. */
const AT_ONCE = 3;
const FIRST_MS = 1_000;
const LONGEST_MS = 30_000;
/** How long until bytes that couldn't be written down are tried again, in ms. */
const RESTORE_MS = 5_000;

const pause = (ms: number, stop: AbortSignal) => new Promise<void>((yes) => {
  const t = setTimeout(yes, ms);
  stop.addEventListener("abort", () => { clearTimeout(t); yes(); }, { once: true });
});
const quoted = (name: string): string => (name === "" ? "The file" : `“${name}”`);

export class HeldFiles {
  private readonly all = new Map<string, Held>();
  private sending = 0;
  private readonly turns: (() => void)[] = [];
  private restoring: ReturnType<typeof setTimeout> | undefined;
  /** Settled once everything so far is written down, or can't be. */
  writing: Promise<unknown> = Promise.resolve();

  constructor(private readonly o: HeldFilesOptions) {}

  /** Those kept from before; `waits`: whether an act that makes a thing of it is still to be done. */
  load(kept: readonly KeptFile[], waits: (hash: string) => boolean): void {
    for (const k of kept) {
      if (this.all.has(k.hash)) continue;
      const f = this.hold(k.hash, k.name, k.size, k.type, k.bytes);
      f.stored = k.bytes === null ? k.why ?? "failed" : true;
      f.used = !waits(k.hash);
      for (const [thing, item] of k.made) this.show(f, thing, item);
    }
  }

  private hold(hash: string, name: string, size: number, type: string, bytes: Blob | null): Held {
    const f: Held = { hash, name, size, type, bytes, made: new Map(), stored: null, declared: false, used: false, sent: 0, whole: false, refusal: null, failed: null, elsewhere: false, late: false, going: false, stop: new AbortController(), release: null };
    this.all.set(hash, f);
    return f;
  }

  /** Takes a file in, and says what it's named by. It's written down once a thing is made of it. */
  async add(file: Blob): Promise<string> {
    const hash = await hashOf(file);
    const was = this.all.get(hash);
    if (was === undefined) this.hold(hash, "", file.size, file.type === "" ? "application/octet-stream" : file.type, file);
    else if (was.bytes === null) {
      // The one that was lost, chosen again.
      Object.assign(was, { bytes: file, failed: null, refusal: null, elsewhere: false });
      for (const [thing] of was.made) showFromHere(thing, file);
      this.putDown(was);
      void this.go(was);
    }
    return hash;
  }

  /** A thing is being made of a file held here. */
  make(hash: string, thing: Key, name: string, about: (f: { size: number; type: string }) => Item): void {
    const f = this.all.get(hash);
    if (f === undefined) return;
    if (name !== "") f.name = name;
    // One the server wouldn't have is asked about again, as its limits may be others now.
    f.refusal = null;
    this.show(f, thing, about(f));
    this.putDown(f);
    void this.go(f);
  }

  private show(f: Held, thing: Key, item: Item): void {
    f.made.set(thing, item);
    if (f.bytes !== null) showFromHere(thing, f.bytes);
  }

  private putDown(f: Held): void {
    const { hash, name, size, type, bytes } = f;
    const kept: KeptFile = { person: this.o.person, hash, name, size, type, bytes, made: [...f.made], why: null };
    f.stored = null;
    const put = this.o.store.putFile(kept).then(async () => {
      if (this.all.get(hash) !== f) return this.o.store.dropFile(this.o.person, hash);
      f.stored = true;
      f.release?.();
      f.release = null;
      // The one that was chosen may be changed or moved by whoever has it; this one stays as it was.
      const own = (await this.o.store.files(this.o.person)).find((k) => k.hash === hash)?.bytes;
      if (own != null) f.bytes = own;
    }).catch(async (e: unknown) => {
      if (this.all.get(hash) !== f) return;
      console.warn("a file couldn't be written down, and is lost if this closes before it's sent:", e);
      f.stored = e instanceof TooBig ? "big" : e instanceof Error && e.name === "QuotaExceededError" ? "full" : "failed";
      if (f.stored === "full") this.o.full();
      f.release ??= this.o.store.holdFile(this.o.person, hash);
      // What it was is still to be known, for saying that it's gone.
      await this.o.store.putFile({ ...kept, bytes: null, why: f.stored }).catch(() => undefined);
      this.restoring ??= setTimeout(() => {
        this.restoring = undefined;
        for (const x of this.all.values()) if (x.bytes !== null && !x.whole && x.stored !== true && x.stored !== null) this.putDown(x);
      }, RESTORE_MS);
    }).then(() => { this.o.changed(); });
    this.writing = Promise.all([this.writing, put]);
  }

  /** The thing as it's to come out, for one made of a file held here. */
  item(thing: Key): Item | undefined {
    for (const f of this.all.values()) {
      const item = f.made.get(thing);
      if (item !== undefined) return f.bytes === null ? item : whole(item, f.size);
    }
    return undefined;
  }

  /** What's shown of things made of these: all of it is here, whatever the server has. */
  expected(): Expected[] {
    return [...this.all.values()].flatMap((f) => (f.bytes === null ? [] : [...f.made.keys()].map((thing): Expected => ({ thing, alter: (item) => whole(item, f.size) }))));
  }

  /** Whether a thing can be made of it now, in a moment, or nobody knows when. */
  stands(hash: string): "now" | "soon" | "later" | Refusal {
    const f = this.all.get(hash);
    if (f === undefined) return "now";
    if (f.declared) {
      void this.go(f);
      return "now";
    }
    if (f.refusal !== null) return f.refusal;
    if (f.elsewhere) return "later";
    void this.go(f);
    return f.late ? "later" : "soon";
  }

  /** Whether the server has all of what a thing was made of, as far as that was this side's to send. */
  isWhole(thing: Key): boolean {
    return [...this.all.values()].every((f) => f.whole || !f.made.has(thing));
  }

  /** A thing was made of it. */
  done(hash: string): void {
    const f = this.all.get(hash);
    if (f === undefined) return;
    f.used = true;
    void this.go(f);
  }

  of(thing: Key): FileState | undefined {
    const f = [...this.all.values()].find((x) => x.made.has(thing));
    return f && stateOf(f);
  }
  /** Those whose rest isn't being sent though the thing is there. */
  get failed(): readonly FileState[] {
    return [...this.all.values()].filter((f) => f.failed !== null && f.used).map(stateOf);
  }
  /** One that isn't kept here and that the server doesn't have yet, so it's gone if this page is; and why. */
  get unkept(): { name: string; why: "full" | "big" | "failed" } | null {
    for (const f of this.all.values()) if (f.bytes !== null && !f.whole && f.made.size > 0 && f.stored !== true && f.stored !== null) return { name: f.name, why: f.stored };
    return null;
  }

  /** The connection is there: sends what the server doesn't have. */
  resume(): void {
    for (const f of this.all.values()) {
      f.elsewhere = f.late = false;
      // The others go once the act that makes a thing of them is to be sent.
      if (f.used) this.retry(f.hash);
    }
  }
  retry(hash: string): void {
    const f = this.all.get(hash);
    if (f === undefined) return;
    if (f.bytes !== null) f.failed = null;
    void this.go(f);
    this.o.changed();
  }

  private async go(f: Held): Promise<void> {
    if (f.going || f.whole || f.refusal !== null || f.failed !== null || !this.o.live()) return;
    f.going = true;
    const { signal } = f.stop;
    let wait = FIRST_MS;
    // `live` may be different after each wait.
    const on = () => this.o.live() && !signal.aborted;
    while (on()) {
      try {
        if (f.bytes === null) {
          await this.askWhatsThere(f, signal);
          break;
        }
        const { arrived, send } = await declare(f.bytes, this.o.ask, signal, f.hash);
        f.sent = arrived;
        f.declared = true;
        this.o.changed();
        await this.turn();
        try {
          await send((n) => { f.sent = n; this.o.changed(); });
        } finally {
          this.sending--;
          this.turns.shift()?.();
        }
        f.whole = true;
        f.release?.();
        f.release = null;
        break;
      } catch (e) {
        if (signal.aborted) break;
        const why = e instanceof NotSent && e.final ? e.message : await readable(f.bytes) ? null : `${quoted(f.name)} was changed or moved after it was chosen.`;
        if (why !== null) {
          if (f.declared) f.failed = why;
          else f.refusal = { code: "AN400", why };
          break;
        }
        if (!f.declared && !f.late) {
          f.late = true;
          this.o.changed();
        }
        await pause(wait, signal);
        wait = Math.min(LONGEST_MS, wait * 2);
      }
    }
    f.going = false;
    if (!signal.aborted) this.o.changed();
  }

  /** For one whose bytes aren't here: the server may have them all, and another page may. */
  private async askWhatsThere(f: Held, stop: AbortSignal): Promise<void> {
    f.sent = await tellOf(f, this.o.ask, stop);
    if (f.sent === f.size) {
      f.whole = f.declared = true;
      return;
    }
    f.elsewhere = await this.o.store.isHeldElsewhere(this.o.person, f.hash);
    if (f.elsewhere) return;
    const reason = f.stored === "big" ? "was too big to keep on this device" : f.stored === "full" ? "had no room on this device" : "couldn't be kept on this device";
    if (f.used) f.failed = `${quoted(f.name)} ${reason}, and the page was closed before all of it was sent.`;
    else f.refusal = { code: "AN410", why: `${quoted(f.name)} ${reason}, and the page was closed before it was sent.` };
  }

  private async turn(): Promise<void> {
    if (this.sending >= AT_ONCE) await new Promise<void>((yes) => { this.turns.push(yes); });
    this.sending++;
  }

  madeOf(hash: string): Key[] {
    return [...(this.all.get(hash)?.made.keys() ?? [])];
  }

  /** What's made of these goes with something that's not to be sent after all. */
  unmake(things: readonly Key[]): void {
    for (const f of this.all.values()) {
      let any = false;
      for (const t of things) {
        if (!f.made.delete(t)) continue;
        showFromHere(t, null);
        any = true;
      }
      if (any && f.made.size === 0) this.drop(f.hash, things);
    }
  }

  /** Lets go of those nothing needs: `wanted` says whether an act still needs one of these strings. */
  tidy(wanted: (of: ReadonlySet<string>) => boolean): void {
    for (const f of this.all.values()) {
      if (f.made.size === 0 || wanted(new Set([f.hash, ...f.made.keys()]))) continue;
      if (!f.used) this.drop(f.hash);
      else if (f.whole && f.stored !== null) {
        // It's still shown from here while this page is there.
        f.stored = null;
        void this.o.store.dropFile(this.o.person, f.hash).catch(() => undefined);
      }
    }
  }

  /** `over`: things that are given up, so nothing needs it for them. */
  drop(hash: string, over: readonly Key[] = []): void {
    const f = this.all.get(hash);
    if (f === undefined) return;
    this.all.delete(hash);
    this.end(f);
    void this.o.store.dropFile(this.o.person, hash, over).catch(() => undefined);
    this.o.changed();
  }

  private end(f: Held): void {
    f.stop.abort();
    f.release?.();
    for (const thing of f.made.keys()) showFromHere(thing, null);
  }
  close(): void {
    clearTimeout(this.restoring);
    for (const f of this.all.values()) this.end(f);
  }
  forget(): void {
    this.close();
    this.all.clear();
  }
}

const stateOf = (f: Held): FileState => ({ hash: f.hash, things: [...f.made.keys()], name: f.name, type: f.type, size: f.size, sent: f.sent, whole: f.whole, failed: f.failed, here: f.bytes !== null });

const whole = (item: Item, size: number): Item => {
  const media = item.is?.media;
  return media === undefined || media.arrived === size ? item : { ...item, is: { ...item.is, media: { ...media, arrived: size } } };
};

const readable = (b: Blob | null): Promise<boolean> => (b === null ? Promise.resolve(true) : b.slice(0, 1).arrayBuffer().then(() => true, () => false));

