/**
 * The words of a thing as several people write them at once: a Yjs document, with the text under
 * the name `body`, whose edits go through the queue as any act does.
 */
import * as Y from "yjs";
import type { Client } from "./client.ts";
import type { Key, Refusal, Row } from "./protocol.ts";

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
  /** Sends what's gathered now: for a page that's closing. */
  flush(): void;
  close(): void;
}

/** How long what's written is gathered before it's sent, in ms. */
const GATHER_MS = 60;
/** How much of the longest message an edit's bytes may take, which base64 makes a third longer. */
const SHARE = 0.6;

/** What a document says beyond `since` (a state vector), as `merge` takes it. */
export const editOf = (doc: Y.Doc, since?: Uint8Array): string => encode(Y.encodeStateAsUpdate(doc, since));

/** Opens the words of `thing`. `write`: whether they'll be written in, which needs the right to. */
export function openText(client: Client, thing: Key, write: boolean): Together {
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

  /** Nothing was ever merged in it: what it says besides, if anything, is where to begin. */
  const begin = async () => {
    const r = await client.once("thing", { things: [thing] });
    if (!open || isReady) return;
    const words = r.ok ? (r.rows as unknown as Row[])[0]?.item?.is?.said?.body : undefined;
    if (typeof words !== "string" || words === "") nowReady();
    else if (write) void client.act("merge", { thing }).done.then((o) => { if (!o.ok) refuse(o); });
    else {
      plain = true;
      doc.transact(() => { body.insert(0, words); }, from);
      nowReady();
    }
  };
  const take = () => {
    if (view.refusal !== null) refuse(view.refusal);
    const fresh = view.ids.filter((id) => !taken.has(id));
    const edits = fresh.flatMap((id) => {
      taken.add(id);
      const row = view.rows.get(id);
      return typeof row?.edit === "string" ? [{ edit: decode(row.edit), own: typeof row.version !== "number" }] : [];
    });
    const given = edits.some((e) => !e.own);
    if (edits.length > 0) {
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
  const stop = view.watch(take);
  take();

  let gathered: Uint8Array[] = [];
  let sending: ReturnType<typeof setTimeout> | undefined;
  const say = (edit: Uint8Array) => {
    void client.act("merge", { thing, edit: encode(edit) }).done.then((o) => {
      // Everything after it rests on it, so it goes along with what's written next.
      if (!o.ok) behind = true;
      if (open) refuse(o.ok ? null : o);
    });
  };
  const send = () => {
    clearTimeout(sending);
    sending = undefined;
    if (gathered.length === 0) return;
    if (behind) {
      behind = false;
      gathered = [];
      say(Y.encodeStateAsUpdate(doc, Y.encodeStateVector(theirs)));
      return;
    }
    const most = (client.hello?.max_message ?? Infinity) * SHARE;
    let some: Uint8Array[] = [];
    let size = 0;
    for (const u of gathered) {
      if (size > 0 && size + u.length > most) {
        say(Y.mergeUpdates(some));
        some = [];
        size = 0;
      }
      some.push(u);
      size += u.length;
    }
    gathered = [];
    say(Y.mergeUpdates(some));
  };
  doc.on("update", (u: Uint8Array, origin: unknown) => {
    if (origin === from) return;
    gathered.push(u);
    sending ??= setTimeout(send, GATHER_MS);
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
    flush: send,
    close: () => {
      send();
      open = false;
      stop();
      view.close();
      doc.destroy();
    },
  };
}
