/**
 * The words of a thing as several people write them at once: a Yjs document, with the text under
 * the name `body`, whose edits go through the queue as any act does.
 */
import * as Y from "yjs";
import type { Client, Draft } from "./client.ts";
import type { Json, Key, Refusal, Row } from "./protocol.ts";

const decode = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const encode = (b: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

export interface Together {
  readonly doc: Y.Doc;
  readonly body: Y.Text;
  /** Settled once the words are there: from the server, or from what's held, with what they wrote themselves that's still on its way. */
  readonly ready: Promise<void>;
  /** Why the words can't be read, or the last of what they wrote couldn't be taken; null once it could. */
  readonly refusal: Refusal | null;
  onRefusal(fn: (r: Refusal | null) => void): () => void;
  /**
   * Settled once something they wrote was refused and nothing more of theirs is on its way. What's
   * here then has words that nobody else sees, so the text is to be opened again.
   */
  readonly over: Promise<void>;
  /** Tells right before what others wrote is put in, when the text can still be written in. */
  onComing(fn: () => void): () => void;
  /** Sends what's gathered now: for a page that's closing. */
  flush(): void;
  close(): void;
}

/** How long what's written is gathered before it's sent, in ms. It's written down here at once. */
const GATHER_MS = 60;
/** How much of the longest message an edit's bytes may take, which base64 makes a third longer. */
const SHARE = 0.6;

/** What a document says beyond `since` (a state vector), as `merge` takes it. */
export const editOf = (doc: Y.Doc, since?: Uint8Array): string => encode(Y.encodeStateAsUpdate(doc, since));

/**
 * Opens the words of `thing`. `write`: whether they may write in it, which can be written in also
 * while that isn't known. `note`: what to keep along with what they write, should it be refused.
 */
export function openText(client: Client, thing: Key, write: boolean | Promise<boolean>, note?: () => Json): Together {
  const doc = new Y.Doc();
  const body = doc.getText("body");
  const view = client.open("text", { thing });
  const from = Symbol("the server");
  const taken = new Set<string>();
  /** What the server has, to say again all that it hasn't after it refused something. */
  const theirs = new Map<number, number>();
  let behind = false;
  let open = true;
  let isReady = false;
  let asked = false;
  /** The words as someone who only reads was given them, while there were no edits to make them of. */
  let plain = false;
  let refusal: Refusal | null = null;
  const refused = new Set<(r: Refusal | null) => void>();
  const expecting = new Set<() => void>();
  const refuse = (r: Refusal | null) => {
    if (r === refusal) return;
    refusal = r;
    for (const fn of refused) fn(r);
  };
  let settle: () => void = () => undefined;
  const ready = new Promise<void>((yes) => { settle = yes; });
  const nowReady = () => {
    isReady = true;
    settle();
  };

  const isOver = () => !open || isReady;
  /** Nothing was ever merged in it: what it says besides, if anything, is where to begin. */
  const begin = async () => {
    const r = await client.once("thing", { things: [thing] });
    if (isOver()) return;
    const words = r.ok ? (r.rows as unknown as Row[])[0]?.item?.is?.said?.body : undefined;
    if (typeof words !== "string" || words === "") {
      nowReady();
      return;
    }
    const may = await write;
    if (isOver()) return;
    if (may && (await client.act("merge", { thing }).done).ok) return;
    if (isOver()) return;
    plain = true;
    doc.transact(() => { body.insert(0, words); }, from);
    nowReady();
  };
  let turnedDown = false;
  let end: () => void = () => undefined;
  const over = new Promise<void>((yes) => { end = yes; });
  const take = () => {
    if (turnedDown && gathered === null && view.ids.every((id) => typeof view.rows.get(id)?.version === "number")) end();
    if (view.refusal !== null) refuse(view.refusal);
    const fresh = view.ids.filter((id) => !taken.has(id));
    const edits = fresh.flatMap((id) => {
      taken.add(id);
      const row = view.rows.get(id);
      return typeof row?.edit === "string" ? [{ edit: decode(row.edit), own: typeof row.version !== "number" }] : [];
    });
    const given = edits.some((e) => !e.own);
    if (edits.length > 0) {
      for (const fn of expecting) fn();
      for (const e of edits) if (!e.own) for (const [who, to] of Y.parseUpdateMeta(e.edit).to) theirs.set(who, Math.max(to, theirs.get(who) ?? 0));
      doc.transact(() => {
        if (plain && given) {
          plain = false;
          body.delete(0, body.length);
        }
        // Together, which is much quicker than one after another where there are thousands.
        Y.applyUpdate(doc, Y.mergeUpdates(edits.map((e) => e.edit)), from);
      }, from);
    }
    if (isReady) return;
    if (given || (view.state === "ready" && !view.current)) nowReady();
    else if (view.current && view.refusal === null && !asked) {
      asked = true;
      void begin();
    }
  };
  /** What's gathered since the last was sent. */
  let gathered: { edit: Uint8Array; draft: Draft } | null = null;
  const stop = view.watch(take);
  // Also of what was written before a reload, or in another tab's time.
  const stopRefused = client.onRefused((r) => {
    if (r.act !== "merge" || r.args.thing !== thing || r.args.edit === undefined) return;
    turnedDown = true;
    refuse({ code: r.code, why: r.why });
    send();
    take();
  });
  let sending: ReturnType<typeof setTimeout> | undefined;
  const send = () => {
    clearTimeout(sending);
    if (gathered === null) return;
    const { draft } = gathered;
    gathered = null;
    const { request, done } = draft.send();
    // The view tells of it later, as of anything they do. It's in the text already.
    taken.add(request);
    void done.then((o) => {
      // Everything after it rests on it, so it goes along with what's written next.
      if (!o.ok) behind = true;
      if (open && !(o.ok && turnedDown)) refuse(o.ok ? null : o);
    });
  };
  take();
  doc.on("update", (u: Uint8Array, origin: unknown) => {
    if (origin === from) return;
    if (gathered !== null && gathered.edit.length + u.length > (client.hello?.max_message ?? Infinity) * SHARE) send();
    const edit = behind ? Y.encodeStateAsUpdate(doc, Y.encodeStateVector(theirs)) : gathered === null ? u : Y.mergeUpdates([gathered.edit, u]);
    behind = false;
    const args = { thing, edit: encode(edit) };
    if (gathered === null) {
      const draft = client.draft("merge", args, note === undefined ? {} : { note: note() });
      taken.add(draft.request);
      gathered = { edit, draft };
      sending = setTimeout(send, GATHER_MS);
    } else {
      gathered.edit = edit;
      gathered.draft.change(args);
    }
  });
  return {
    doc,
    body,
    ready,
    get refusal() { return refusal; },
    onRefusal: (fn) => {
      refused.add(fn);
      return () => { refused.delete(fn); };
    },
    over,
    onComing: (fn) => {
      expecting.add(fn);
      return () => { expecting.delete(fn); };
    },
    flush: send,
    close: () => {
      send();
      open = false;
      stopRefused();
      stop();
      view.close();
      doc.destroy();
    },
  };
}
