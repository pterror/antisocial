/** Files sent while there's no connection, or none for long enough: shown at once, kept, sent once and in order, and given back. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { hashOf, mediaArgs, mediaPath } from "../../client/files.ts";
import { memoryStore, newKey, type Client, type Json, type Key, type Row } from "../../client/index.ts";
import { TooBig, type Store } from "../../client/store.ts";
import { filesOf } from "../../ui/modules/attachments.tsx";
import { CLEANUP_MS, canRun, someone, startServer, until, type Server, type Someone, type Wire } from "./server.ts";

setDefaultTimeout(30_000);

const bytes = (n: number, fill: number) => new Blob([new Uint8Array(n).fill(fill)], { type: "image/png" });

describe.skipIf(!canRun)("files that wait", () => {
  let server: Server;
  let ana: Someone & { wire: () => Wire };
  let ben: Someone & { wire: () => Wire };
  let room: Key;
  beforeAll(async () => {
    server = await startServer({ args: ["--max-file", "9000000"] });
    [ana, ben] = await Promise.all([someone(server, "Ana"), someone(server, "Ben")]);
    const a = ana.client();
    room = newKey();
    expect((await a.act("create_community", { name: "pond", open: true, key: room }).done).ok).toBe(true);
    const b = ben.client();
    expect((await b.act("join_in", { place: room }).done).ok).toBe(true);
    await a.close();
    await b.close();
  });
  afterAll(async () => { await server.close(); }, CLEANUP_MS);

  const place = async (name: string): Promise<Key> => {
    const a = ana.client();
    const key = newKey();
    const made = await a.act("create_channel", { place: room, name, key }).done;
    await a.close();
    if (!made.ok) throw new Error(made.why);
    return key;
  };
  const rows = (c: { rows: ReadonlyMap<string, unknown> }): Row[] => [...c.rows.values()] as Row[];
  /** What's there: the words, and of each file whether all of it is. */
  const said = (v: { ids: readonly string[]; rows: ReadonlyMap<string, unknown> }) => v.ids.map((id) => v.rows.get(id) as Row).map((r) => [r.item?.is?.said?.body, filesOf(r).map((f) => f.ready)]).reverse();
  const post = async (c: Client, at: Key, text: string, files: readonly Blob[], note: Json = { sent: newKey(), what: "Your post" }): Promise<{ key: Key; things: Key[] }> => {
    const things: Key[] = [];
    for (const f of files) {
      const hash = await c.holdFile(f);
      const thing = newKey();
      c.act("add_media", mediaArgs(hash, thing, { name: "a.png", width: 4, height: 4 }), { note });
      things.push(thing);
    }
    const key = newKey();
    c.act("say", { place: at, text, key, with: things }, { note });
    return { key, things };
  };
  /** Waits until nothing of hers is kept there, or for a while. */
  const emptied = async (store: Store) => {
    for (let i = 0; i < 300 && (await store.files(ana.person)).length + (await store.acts(ana.person)).length > 0; i++) await Bun.sleep(10);
  };
  /** A store that has the place as it was seen. */
  const seen = async (at: Key, store = memoryStore()): Promise<Store> => {
    const c = ana.client({ store });
    const v = c.open("place", { place: at });
    await until(() => v.current, "it's seen");
    await c.close();
    return store;
  };
  const cutOff = (who: { wire: () => Wire }) => {
    const w = who.wire();
    w.cut = true;
    return w;
  };

  test("shown at once from the file, there again after a reload, and sent once in order with the words around it", async () => {
    const at = await place("order");
    const store = await seen(at);
    const first = ana.client({ store, socket: cutOff(ana).socket });
    first.act("say", { place: at, text: "one" });
    // More than one piece of it.
    const big = bytes(5_000_000, 7);
    const { things: [thing = ""] } = await post(first, at, "two", [big, bytes(10, 8)]);
    first.act("say", { place: at, text: "three" });
    const v = first.open("place", { place: at });
    await until(() => v.ids.length === 3, "all are shown");
    expect(said(v)).toEqual([["one", []], ["two", [true, true]], ["three", []]]);
    expect(mediaPath(thing).startsWith("blob:")).toBe(true);
    await first.close();
    expect(mediaPath(thing)).toBe(`/media/${thing}`);

    const asked: string[] = [];
    const wire = cutOff(ana);
    const again = ana.client({ store, socket: wire.socket, ask: (path, init) => { asked.push(`${init.method ?? ""} ${path}`); return ana.ask(path, init); } });
    const w = again.open("place", { place: at });
    await until(() => w.ids.length === 3, "all are shown again");
    expect(said(w)).toEqual([["one", []], ["two", [true, true]], ["three", []]]);
    expect(mediaPath(thing).startsWith("blob:")).toBe(true);
    expect(asked).toEqual([]);
    const b = ben.client();
    const theirs = b.open("place", { place: at });
    await until(() => theirs.state === "ready", "it's open there");
    wire.cut = false;
    again.wake();
    await until(() => theirs.ids.length === 3 && rows(theirs).flatMap(filesOf).every((f) => f.ready), "all of it is there for others", 10_000);
    expect(said(theirs)).toEqual([["one", []], ["two", [true, true]], ["three", []]]);
    expect((await (await ben.ask(`/media/${thing}`)).arrayBuffer()).byteLength).toBe(big.size);
    expect(asked.filter((x) => x.startsWith("PATCH")).length).toBe(3);
    await emptied(store);
    expect(await store.files(ana.person)).toEqual([]);
    expect(said(w)).toEqual([["one", []], ["two", [true, true]], ["three", []]]);
    await again.close();
    await b.close();
  });

  test("a file is forgotten once it's sent, also where it's looked at before what sent it is gone from the store", async () => {
    const at = await place("forgotten");
    const on = memoryStore();
    let asked = 0;
    // How long a busy disk takes to say what's stored.
    const store: Store = { ...on, save: async (v, d) => { await Bun.sleep(300); return on.save(v, d); }, dropFile: (...a) => { asked++; return on.dropFile(...a); } };
    const c = ana.client({ store });
    const { things: [thing = ""] } = await post(c, at, "sent", [bytes(80, 17)]);
    await until(() => c.waiting === 0 && c.file(thing)?.whole === true, "it's sent");
    // Anything that happens to a file has all of them looked at.
    for (let i = 0; i < 20; i++) {
      c.sendFile(c.file(thing)?.hash ?? "");
      await Bun.sleep(50);
    }
    await emptied(on);
    expect(await on.files(ana.person)).toEqual([]);
    expect(asked).toBe(1);
    await c.close();
  });

  test("bytes that were on their way when the page was closed go on from where they were", async () => {
    const at = await place("halfway");
    const store = memoryStore();
    let pieces = 0;
    const first = ana.client({ store, ask: (path, init) => (init.method === "PATCH" && ++pieces > 1 ? new Promise(() => undefined) : ana.ask(path, init)) });
    const { key, things: [thing = ""] } = await post(first, at, "a long one", [bytes(8_500_000, 3)]);
    await until(() => pieces === 2 && first.waiting === 0, "the first piece is there, and the post");
    await first.close();
    const sent: string[] = [];
    const second = ana.client({ store, ask: (path, init) => { if (init.method === "PATCH") sent.push(new Headers(init.headers).get("upload-offset") ?? ""); return ana.ask(path, init); } });
    const v = second.open("place", { place: at });
    await until(() => (v.rows.get(key) as Row | undefined)?.item !== undefined, "it's there");
    // All of it is here, whatever the server has.
    expect(said(v)).toEqual([["a long one", [true]]]);
    await until(() => second.file(thing)?.whole === true, "the rest went", 10_000);
    expect(sent).toEqual(["4194304", "8388608"]);
    await second.close();
  });

  test("a picture is only made somebody's once it's there, and what's about something else doesn't wait for that", async () => {
    const at = await place("meanwhile");
    let free: () => void = () => undefined;
    const slow = new Promise<void>((yes) => { free = yes; });
    const c = ana.client({ ask: async (path, init) => { if (init.method === "PATCH") await slow; return ana.ask(path, init); } });
    await until(() => c.status === "live", "it's connected");
    c.introduce([{ person: ana.person, name: "Ana", picture: null }]);
    const thing = newKey();
    c.act("add_media", mediaArgs(await c.holdFile(bytes(20, 9)), thing, {}));
    const made = c.act("set_picture", { thing: ana.person, use: "avatar", picture: thing }, { whole: [thing] });
    expect(c.who(ana.person)?.picture).toBe(thing);
    const said = await c.act("say", { place: at, text: "meanwhile" }).done;
    expect(said.ok).toBe(true);
    expect(c.waiting).toBe(1);
    free();
    expect((await made.done).ok).toBe(true);
    expect((await ben.ask(`/media/${thing}`)).status).toBe(200);
    await c.close();
  });

  test("a file the server won't have takes what it went with along, all of it kept to be had again, also after a reload", async () => {
    const at = await place("too large");
    const store = await seen(at);
    const wire = cutOff(ana);
    const c = ana.client({ store, socket: wire.socket });
    const { things: [thing = ""] } = await post(c, at, "look at this", [bytes(9_000_001, 1)]);
    c.act("say", { place: at, text: "after it" });
    const v = c.open("place", { place: at });
    await until(() => v.ids.length === 2, "both are shown");
    wire.cut = false;
    c.wake();
    await until(() => c.refused.length === 2 && c.waiting === 0, "it's refused");
    expect(c.refused.map((q) => [q.act, q.refused?.why])).toEqual([["add_media", "this file is too large"], ["say", "this file is too large"]]);
    await until(() => v.ids.length === 1 && v.current, "it's not shown any more");
    await c.close();
    const d = ana.client({ store });
    await until(() => d.refused.length === 2, "it's still kept");
    expect([d.file(thing)?.here, mediaPath(thing).startsWith("blob:")]).toEqual([true, true]);
    // Tried again, the server says the same, and it's kept as before.
    d.again(d.refused.map((q) => q.request));
    expect(d.refused).toEqual([]);
    await until(() => d.refused.length === 2, "it's refused again");
    d.letGo(d.refused.map((q) => q.request));
    expect(d.file(thing)).toBeUndefined();
    await emptied(store);
    expect([await store.files(ana.person), await store.acts(ana.person)]).toEqual([[], []]);
    await d.close();
  });

  test("where they may not post any more, the words and the file are kept", async () => {
    const at = await place("shut");
    const wire = ben.wire();
    const store = memoryStore();
    const c = ben.client({ store, socket: wire.socket });
    await until(() => c.status === "live", "it's connected");
    wire.set(true);
    await until(() => c.status !== "live", "it's cut off");
    const { things: [thing = ""] } = await post(c, at, "too late", [bytes(30, 4)]);
    const a = ana.client();
    expect((await a.act("remove", { thing: at }).done).ok).toBe(true);
    await a.close();
    wire.set(false);
    c.wake();
    await until(() => c.refused.length === 1 && c.waiting === 0, "it's refused");
    expect(c.refused[0]?.act).toBe("say");
    expect(c.file(thing)?.here).toBe(true);
    await c.close();
    expect((await store.files(ben.person)).map((f) => f.bytes?.size)).toEqual([30]);
  });

  test("taken back before it's sent, nothing of it is, and what was said about it is given back", async () => {
    const at = await place("second thoughts");
    const store = await seen(at);
    const wire = cutOff(ana);
    const asked: string[] = [];
    const ask: typeof ana.ask = (path, init) => { asked.push(path); return ana.ask(path, init); };
    const first = ana.client({ store, socket: wire.socket, ask });
    const { key, things: [thing = ""] } = await post(first, at, "no, better not", [bytes(40, 5)]);
    first.act("like", { thing: key });
    first.act("say", { place: at, text: "about it", reply_to: key }, { note: { sent: "other", what: "Your reply" } });
    first.act("say", { place: at, text: "this one stays" });
    await first.close();

    const other = ana.client({ store, socket: cutOff(ana).socket, ask });
    const c = ana.client({ store, socket: wire.socket, ask });
    const v = c.open("place", { place: at });
    const w = other.open("place", { place: at });
    await until(() => v.ids.length === 3 && w.ids.length === 3, "all are shown");
    c.act("remove", { thing: key });
    expect(said(v)).toEqual([["this one stays", []]]);
    expect(said(w).map(([x]) => x)).not.toContain("no, better not");
    expect(c.refused.map((q) => q.args.text)).toEqual(["about it"]);
    expect([c.file(thing), mediaPath(thing)]).toEqual([undefined, `/media/${thing}`]);
    const told: string[] = [];
    c.onRefused((r) => { told.push(r.why); });
    wire.cut = false;
    c.wake();
    await until(() => c.waiting === 0 && v.current, "the rest is sent");
    expect(said(v)).toEqual([["this one stays", []]]);
    expect([told, asked]).toEqual([[], []]);
    expect(await store.files(ana.person)).toEqual([]);
    await c.close();
    await other.close();
  });

  test("taken back when it had been sent and the answer was lost, it's removed there too", async () => {
    const at = await place("unheard");
    const store = await seen(at);
    const sent = ana.client({ store });
    const { key } = await post(sent, at, "it got there", [bytes(50, 6)]);
    // As it's kept until the views that have it are.
    const [acts, files] = [await store.acts(ana.person), await store.files(ana.person)];
    await until(() => sent.waiting === 0, "it's sent");
    await sent.close();
    for (const q of acts) await store.putAct(q);
    for (const f of files) await store.putFile(f);
    const wire = cutOff(ana);
    const c = ana.client({ store, socket: wire.socket });
    const v = c.open("place", { place: at });
    await until(() => v.ids.length === 1, "it's shown");
    c.discard(key);
    expect(v.ids).toEqual([]);
    wire.cut = false;
    c.wake();
    await until(() => c.waiting === 0 && v.current, "it's removed");
    const b = ben.client();
    const r = await b.once("place", { place: at });
    expect(r.ok && r.rows).toEqual([]);
    await b.close();
    await c.close();
  });

  test("a post that's removed while its picture is on its way takes that along, there and here, also over a reload", async () => {
    const at = await place("in the middle");
    const store = memoryStore();
    let pieces = 0;
    const stuck: typeof ana.ask = (path, init) => (init?.method === "PATCH" && ++pieces > 1 ? new Promise(() => undefined) : ana.ask(path, init));
    const wire = ana.wire();
    const c = ana.client({ store, socket: wire.socket, ask: stuck });
    const v = c.open("place", { place: at });
    const { key, things: [thing = ""] } = await post(c, at, "wrong picture", [bytes(8_600_000, 13)]);
    await until(() => pieces === 2 && c.waiting === 0 && (v.rows.get(key) as Row | undefined)?.waiting === undefined, "it's posted, with half a picture");
    expect(c.isUnsent(key)).toBe(false);
    wire.set(true);
    await until(() => c.status !== "live", "it's cut off");
    c.act("remove", { thing: key });
    expect([v.ids, c.file(thing), mediaPath(thing)]).toEqual([[], undefined, `/media/${thing}`]);
    await c.close();
    expect(await store.files(ana.person)).toEqual([]);

    const asked: string[] = [];
    const next = ana.client({ store, ask: (path, init) => { asked.push(path); return ana.ask(path, init); } });
    const refusals: string[] = [];
    next.onRefused((r) => { refusals.push(r.why); });
    const w = next.open("place", { place: at });
    await until(() => next.waiting === 0 && w.current && next.status === "live", "it's removed");
    expect([w.ids, asked, refusals]).toEqual([[], [], []]);
    expect((await ana.ask(`/media/${thing}`)).status).toBe(404);
    const left = await next.once("thing", { things: [thing] });
    expect(left.ok && left.rows.filter((r) => (r as unknown as Row).item !== undefined)).toEqual([]);
    await emptied(store);
    await next.close();
  });

  test("one whose answer was lost with the connection can be taken back while it's away, and is gone there with its picture", async () => {
    const at = await place("no answer");
    const store = await seen(at);
    let deaf = false;
    const wire = ana.wire();
    const c = ana.client({
      store,
      socket: () => {
        const s = wire.socket();
        return new Proxy(s, { get: (t, k) => { const x = Reflect.get(t, k) as unknown; return typeof x === "function" ? (x as () => unknown).bind(t) : x; }, set: (t, k, fn) => Reflect.set(t, k, k === "onmessage" ? (e: MessageEvent) => { if (!deaf) (fn as (e: MessageEvent) => void)(e); } : fn) });
      },
    });
    const v = c.open("place", { place: at });
    await until(() => v.current, "it's open");
    const thing = newKey();
    c.act("add_media", mediaArgs(await c.holdFile(bytes(70, 14)), thing, {}));
    await until(() => c.file(thing)?.whole === true && c.waiting === 0, "the picture is there");
    deaf = true;
    const key = newKey();
    c.act("say", { place: at, text: "did it get there", key, with: [thing] });
    const b = ben.client();
    const theirs = b.open("place", { place: at });
    await until(() => theirs.ids.length === 1, "it did");
    expect(c.isUnsent(key)).toBe(false);
    wire.set(true);
    await until(() => c.status !== "live", "it's cut off");
    expect(c.isUnsent(key)).toBe(true);
    c.discard(key);
    expect(v.ids).toEqual([]);
    deaf = false;
    wire.set(false);
    c.wake();
    await until(() => theirs.ids.length === 0 && c.waiting === 0, "it's removed");
    expect((await ana.ask(`/media/${thing}`)).status).toBe(404);
    await Promise.all([b.close(), c.close()]);
  });

  test("what's said on one's own page doesn't wait for a picture of oneself, and of two such pictures the later stays", async () => {
    let free: () => void = () => undefined;
    const slow = new Promise<void>((yes) => { free = yes; });
    const first = bytes(5_000_000, 15);
    const hash = await hashOf(first);
    const c = ana.client({ ask: async (path, init) => { if (init.method === "PATCH" && path.includes(hash)) await slow; return ana.ask(path, init); } });
    await until(() => c.status === "live", "it's connected");
    const picture = async (b: Blob) => {
      const thing = newKey();
      c.act("add_media", mediaArgs(await c.holdFile(b), thing, {}));
      return { thing, set: c.act("set_picture", { thing: ana.person, use: "avatar", picture: thing }, { whole: [thing] }) };
    };
    const one = await picture(first);
    const two = await picture(bytes(30, 16));
    expect((await c.act("say", { place: ana.person, text: "still me" }).done).ok).toBe(true);
    await until(() => c.file(two.thing)?.whole === true, "the second is there");
    expect(c.waiting).toBe(2);
    free();
    expect([(await one.set.done).ok, (await two.set.done).ok]).toEqual([true, true]);
    const b = ben.client();
    const r = await b.once("person", { person: ana.person });
    expect(r.ok && r.rows[0]?.pictures).toEqual([{ use: "avatar", picture: two.thing }]);
    await Promise.all([b.close(), c.close()]);
  });

  test("a large file is named by the same hash, worked out in pieces", async () => {
    for (const n of [0, 55, 56, 64, 119, 1_048_576, 2_097_152 + 77]) {
      const all = new Uint8Array(n);
      for (let i = 0; i < n; i += 65_536) crypto.getRandomValues(all.subarray(i, i + 65_536));
      // It says that it's large, and can't be read at once.
      const file = Object.defineProperties(new Blob([all]), { arrayBuffer: { value: () => Promise.reject(new Error("too large")) }, slice: { value: (from: number, to: number) => new Blob([all.subarray(from, to)]) } });
      let read = 0;
      Object.defineProperty(file, "size", { get: () => (read++ === 0 ? 3_000_000_000 : n) });
      expect(await hashOf(file)).toBe(new Bun.CryptoHasher("sha256").update(all).digest("hex"));
    }
  });

  /** A store that has no room for bytes, and says why. */
  const without = (e: () => Error | null): Store => {
    const s = memoryStore();
    return { ...s, putFile: (f) => { const no = f.bytes === null ? null : e(); return no === null ? s.putFile(f) : Promise.reject(no); } };
  };
  const full = () => Object.assign(new Error("no room"), { name: "QuotaExceededError" });

  test("a file that can't be kept is sent all the same, and it's said that it's only here; closed before, the words are kept and it's said what's missing", async () => {
    const at = await place("no room");
    for (const [why, e, words] of [["full", full, "had no room on this device"], ["big", () => new TooBig(), "was too big to keep on this device"]] as const) {
      const store = without(e);
      const wire = cutOff(ana);
      const c = ana.client({ store, socket: wire.socket });
      await post(c, at, `sent, ${why}`, [bytes(60, 7)]);
      await until(() => c.unstored === why, "it says that it isn't kept");
      expect(c.unstoredFile).toBe("a.png");
      wire.cut = false;
      c.wake();
      await until(() => c.waiting === 0 && c.unstored === null, "it's sent, and no matter any more");
      await c.close();

      const away = ana.client({ store, socket: cutOff(ana).socket });
      // The server has never had these.
      await post(away, at, `lost, ${why}`, [bytes(61, why === "full" ? 8 : 9)]);
      await until(() => away.unstored === why, "it says that it isn't kept");
      await away.close();
      const next = ana.client({ store });
      await until(() => next.refused.length === 2, "it's said that it's gone");
      expect(next.refused.map((q) => q.refused?.why)).toEqual([`“a.png” ${words}, and the page was closed before it was sent.`, `“a.png” ${words}, and the page was closed before it was sent.`]);
      expect(next.refused[1]?.args.text).toBe(`lost, ${why}`);
      next.letGo(next.refused.map((q) => q.request));
      await next.close();
    }
  });

  test("a picture whose rest was lost before it was made somebody's isn't, and it's said why", async () => {
    const store = without(full);
    let pieces = 0;
    const c = ana.client({ store, ask: (path, init) => (init.method === "PATCH" && ++pieces > 1 ? new Promise(() => undefined) : ana.ask(path, init)) });
    const thing = newKey();
    c.act("add_media", mediaArgs(await c.holdFile(bytes(5_000_000, 77)), thing, { name: "me.png" }));
    c.act("set_picture", { thing: ana.person, use: "avatar", picture: thing }, { whole: [thing], note: { sent: "p", what: "The picture you chose" } });
    await until(() => pieces === 2 && c.waiting === 1, "some of it is there, and the thing");
    await c.close();
    const d = ana.client({ store });
    await until(() => d.refused.length === 1 && d.waiting === 0, "it's refused");
    expect(d.refused[0]?.refused?.why).toBe("“me.png” had no room on this device, and the page was closed before all of it was sent.");
    expect(d.unfinished).toEqual([]);
    d.letGo(d.refused.map((q) => q.request));
    expect(d.file(thing)).toBeUndefined();
    await d.close();
  });

  test("once there's room, a file is kept after all", async () => {
    const at = await place("room again");
    let no: Error | null = full();
    const store = without(() => no);
    const c = ana.client({ store, socket: cutOff(ana).socket });
    await post(c, at, "wait", [bytes(70, 1)]);
    await until(() => c.unstored === "full", "it says so");
    no = null;
    await until(() => c.unstored === null, "it's kept", 8000);
    expect((await store.files(ana.person))[0]?.bytes?.size).toBe(70);
    await c.close();
  });
});
