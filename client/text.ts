/**
 * The words of a thing as several people write them at once: a Yjs document, with the text under
 * the name `body`, whose edits go through the queue as any act does.
 */
import * as Y from "yjs";
import type { Client } from "./client.ts";
import type { Key } from "./protocol.ts";

const decode = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const encode = (b: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

export interface Together {
  readonly doc: Y.Doc;
  readonly body: Y.Text;
  /** Settled once the words are there to write in. */
  readonly ready: Promise<void>;
  close(): void;
}

/** How long what's written is gathered before it's sent, in ms. */
const GATHER_MS = 60;

/**
 * Opens the words of `thing`. `write`: whether they'll be written in, which needs the right to and
 * makes sure there are edits to start from.
 */
export function openText(client: Client, thing: Key, write: boolean): Together {
  const doc = new Y.Doc();
  const body = doc.getText("body");
  const view = client.open("text", { thing });
  const from = Symbol("the server");
  const taken = new Set<string>();
  let ready: () => void = () => undefined;
  const isReady = new Promise<void>((yes) => { ready = yes; });
  const take = () => {
    const fresh = view.ids.filter((id) => !taken.has(id));
    if (fresh.length > 0) {
      doc.transact(() => {
        for (const id of fresh) {
          taken.add(id);
          const edit = view.rows.get(id)?.edit;
          if (typeof edit === "string") Y.applyUpdate(doc, decode(edit), from);
        }
      }, from);
    }
    if (view.ids.length > 0 || (view.current && !write)) ready();
  };
  const stop = view.watch(take);
  take();
  if (write) void client.act("merge", { thing }).done;
  let gathered: Uint8Array[] = [];
  let sending: ReturnType<typeof setTimeout> | undefined;
  const send = () => {
    clearTimeout(sending);
    sending = undefined;
    if (gathered.length === 0) return;
    const edit = encode(Y.mergeUpdates(gathered));
    gathered = [];
    void client.act("merge", { thing, edit });
  };
  doc.on("update", (u: Uint8Array, origin: unknown) => {
    if (origin === from) return;
    gathered.push(u);
    sending ??= setTimeout(send, GATHER_MS);
  });
  return {
    doc,
    body,
    ready: isReady,
    close: () => {
      send();
      stop();
      view.close();
      doc.destroy();
    },
  };
}
