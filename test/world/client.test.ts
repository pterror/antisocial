/** Several clients of the real server: what each shows is what is so, also after being away. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { placeLine, Timeline, memoryStore, newKey, type Client, type Key, type Opened, type Row } from "../../client/index.ts";
import { declare, mediaArgs, mediaPath } from "../../client/files.ts";
import { openText } from "../../client/text.ts";
import { CLEANUP_MS, canRun, someone, startServer, until, type Server, type Someone, type Wire } from "./server.ts";

setDefaultTimeout(20_000);
const words = (rows: Iterable<unknown>) => [...rows].map((r) => (r as Row).item?.is?.said?.body);
const shown = (v: Opened) => words(v.ids.map((id) => v.rows.get(id)));

describe.skipIf(!canRun)("the client", () => {
  let server: Server;
  let ana: Someone & { wire: () => Wire };
  let ben: Someone & { wire: () => Wire };
  let a: Client;
  let b: Client;
  let room: Key;
  let general: Key;
  const ok = async (c: Client, act: string, args: Record<string, never> | object) => {
    const o = await c.act(act, args as never).done;
    if (!o.ok) throw new Error(`${act}: ${o.code} ${o.why}`);
    return o;
  };
  const channel = async (name: string) => {
    const key = newKey();
    await ok(a, "create_channel", { place: room, name, key });
    return key;
  };

  beforeAll(async () => {
    server = await startServer();
    [ana, ben] = await Promise.all([someone(server, "Ana"), someone(server, "Ben")]);
    a = ana.client();
    b = ben.client();
    room = newKey();
    await ok(a, "create_community", { name: "pond", open: true, channels: ["general"], key: room });
    await ok(b, "join_in", { place: room });
    const holds = await a.once("holds", { place: room });
    general = holds.ok ? (holds.rows[0]?.thing as Key) : "";
  }, 60_000);
  afterAll(async () => {
    await a.close();
    await b.close();
    await server.close();
  }, CLEANUP_MS);

  test("what's said shows at once here, then there, and stays one row", async () => {
    const at = await channel("one");
    const va = a.open("place", { place: at });
    const vb = b.open("place", { place: at });
    await until(() => va.current && vb.current, "both open");
    const said = a.act("say", { place: at, text: "hello", key: newKey() });
    expect(shown(va)).toEqual(["hello"]);
    expect((va.rows.get(va.ids[0] ?? "") as unknown as Row).waiting).toBe(said.request);
    await until(() => vb.ids.length === 1, "it arrives");
    await until(() => (va.rows.get(va.ids[0] ?? "") as unknown as Row).waiting === undefined, "it settles");
    expect(shown(va)).toEqual(["hello"]);
    expect(b.who(ana.person)?.name).toBe("Ana");
    va.close();
    vb.close();
  });

  test("a view opened after everything has gone quiet is told of its rows", async () => {
    const at = await channel("quiet");
    await b.act("say", { place: at, text: "before", key: newKey() }).done;
    await Bun.sleep(200);
    const v = a.open("place", { place: at });
    let told = 0;
    v.watch((rows, order) => { if (rows === null || rows.size > 0 || order) told++; });
    await until(() => v.current, "it opens");
    expect(told).toBeGreaterThan(0);
    expect(shown(v)).toEqual(["before"]);
    v.close();
  });

  test("likes and reactions count once, at once and after", async () => {
    const at = await channel("likes");
    const thing = newKey();
    await ok(a, "say", { place: at, text: "x", key: thing });
    const va = a.open("place", { place: at });
    const vb = b.open("place", { place: at });
    await until(() => va.current && vb.current, "both open");
    const counts = (v: Opened) => (v.rows.get(thing) as unknown as Row).item?.counts ?? {};
    const seen: unknown[] = [];
    va.watch(() => { seen.push(counts(va)["reaction 🐸"]); });
    a.act("emoji", { thing, emoji: "🐸" });
    expect(counts(va)).toEqual({ "reaction 🐸": 1 });
    await until(() => counts(vb)["reaction 🐸"] === 1, "Ben sees it");
    await until(() => a.waiting === 0, "answered");
    await Bun.sleep(200);
    expect(seen.every((n) => n === 1)).toBe(true);
    await ok(b, "emoji", { thing, emoji: "🐸" });
    await until(() => counts(va)["reaction 🐸"] === 2, "both");
    await ok(a, "emoji", { thing, emoji: "🐸", yes: false });
    await until(() => counts(va)["reaction 🐸"] === 1 && counts(vb)["reaction 🐸"] === 1, "one left");
    va.close();
    vb.close();
  });

  test("what's refused is taken back, with why", async () => {
    const quiet = newKey();
    await ok(a, "create_channel", { place: room, name: "private", only: ana.person, key: quiet });
    const v = b.open("place", { place: quiet });
    await until(() => v.state === "refused", "Ben may not see it");
    const out = await b.act("say", { place: quiet, text: "let me in" }).done;
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.why.length).toBeGreaterThan(3);
    expect(v.ids).toEqual([]);
    v.close();
  });

  test("what's done offline waits, survives a reload, and is done once in order", async () => {
    const at = await channel("offline");
    const store = memoryStore();
    const wire = ben.wire();
    let c = ben.client({ socket: wire.socket, store });
    let v = c.open("place", { place: at });
    await until(() => v.current, "open");
    await ok(a, "say", { place: at, text: "before", key: newKey() });
    await until(() => v.ids.length === 1, "has it");
    wire.set(true);
    await until(() => c.status !== "live", "noticed");
    for (const text of ["one", "two", "three"]) c.act("say", { place: at, text, key: newKey() });
    await ok(a, "say", { place: at, text: "meanwhile", key: newKey() });
    expect(shown(v)).toEqual(["three", "two", "one", "before"]);
    // The page is closed and opened again, still without a network.
    await c.close();
    c = ben.client({ socket: wire.socket, store });
    v = c.open("place", { place: at });
    await until(() => v.ids.length === 4, "everything is there from the store");
    expect(shown(v)).toEqual(["three", "two", "one", "before"]);
    wire.set(false);
    c.wake();
    await until(() => c.waiting === 0 && v.ids.length === 5 && v.ids.every((id) => (v.rows.get(id) as unknown as Row).waiting === undefined), "all settled");
    expect(shown(v)).toEqual(["three", "two", "one", "meanwhile", "before"]);
    const fresh = await a.once("place", { place: at });
    expect(fresh.ok ? words(fresh.rows) : fresh).toEqual(["three", "two", "one", "meanwhile", "before"]);
    await c.close();
  });

  test("a list of pages asked for in parts is all there offline", async () => {
    const top = newKey();
    await ok(a, "create_community", { name: "many", open: true, channels: ["one", "two", "three"], key: top });
    await ok(b, "join_in", { place: top });
    const store = memoryStore();
    const wire = ben.wire();
    let c = ben.client({ socket: wire.socket, store });
    const first = c.open("pages", { place: top, count: 2 });
    await until(() => first.current && first.ids.length === 2, "the first part");
    const after = first.ids.at(-1) ?? "";
    const rest = c.open("pages", { place: top, count: 2, after });
    await until(() => rest.current && rest.ids.length === 1, "the rest");
    const all = [...first.ids, ...rest.ids];
    wire.set(true);
    await c.close();
    c = ben.client({ socket: wire.socket, store });
    const parts = [c.open("pages", { place: top, count: 2 }), c.open("pages", { place: top, count: 2, after })];
    await until(() => parts.flatMap((p) => [...p.ids]).length === 3, "both parts from the store");
    expect(parts.flatMap((p) => [...p.ids])).toEqual(all);
    await c.close();
  });

  test("a place made offline can be written in at once", async () => {
    const wire = ana.wire();
    const c = ana.client({ socket: wire.socket });
    await until(() => c.status === "live", "live");
    wire.set(true);
    await until(() => c.status !== "live", "noticed");
    const at = newKey();
    c.act("create_channel", { place: room, name: "made offline", key: at });
    c.act("say", { place: at, text: "first!", key: newKey() });
    const v = c.open("place", { place: at });
    expect(v.state).toBe("ready");
    expect(shown(v)).toEqual(["first!"]);
    wire.set(false);
    c.wake();
    await until(() => v.current && c.waiting === 0, "caught up");
    expect(shown(v)).toEqual(["first!"]);
    const there = await b.once("place", { place: at });
    expect(there.ok ? words(there.rows) : there).toEqual(["first!"]);
    await c.close();
  });

  test("an answer lost with the connection doesn't do it twice", async () => {
    const at = await channel("lost answers");
    const wire = ben.wire();
    const c = ben.client({ socket: wire.socket });
    const v = c.open("place", { place: at });
    await until(() => v.current, "open");
    for (let i = 0; i < 12; i++) {
      c.act("say", { place: at, text: String(i), key: newKey() });
      await Bun.sleep(i % 4);
      wire.set(true);
      wire.set(false);
      c.wake();
      await Bun.sleep(5);
    }
    await until(() => c.status === "live" && c.waiting === 0, "all through", 10_000);
    const there = await a.once("place", { place: at });
    expect(there.ok ? words(there.rows).reverse() : there).toEqual(Array.from({ length: 12 }, (_, i) => String(i)));
    await until(() => v.ids.length === 12, "and shown");
    await c.close();
  });

  test("the server going away and coming back loses nothing", async () => {
    const at = await channel("crash");
    const va = a.open("place", { place: at });
    await until(() => va.current, "open");
    await server.kill();
    await until(() => a.status !== "live", "noticed");
    a.act("say", { place: at, text: "are you there", key: newKey() });
    expect(shown(va)).toEqual(["are you there"]);
    await server.start();
    a.wake();
    b.wake();
    await until(() => a.waiting === 0 && va.current, "through");
    const there = await b.once("place", { place: at });
    expect(there.ok ? words(there.rows) : there).toEqual(["are you there"]);
    va.close();
  }, 20_000);

  const said = (t: Timeline) => words([...t.rows().values()]);

  test("a timeline has no gaps, however much arrives", async () => {
    const at = await channel("long");
    for (let i = 0; i < 30; i++) a.act("say", { place: at, text: String(i), key: newKey() });
    await until(() => a.waiting === 0, "said", 10_000);
    const t = new Timeline(b, placeLine(at), 10);
    await until(() => t.settled, "open");
    expect(said(t)).toEqual(Array.from({ length: 10 }, (_, i) => String(29 - i)));
    t.older(10);
    await until(() => t.settled, "more");
    expect(said(t).length).toBe(20);
    expect(t.whole).toBe(false);
    for (let i = 30; i < 260; i++) a.act("say", { place: at, text: String(i), key: newKey() });
    await until(() => a.waiting === 0 && said(t)[0] === "259", "the rest", 30_000);
    await until(() => t.settled, "gathered");
    expect(said(t)).toEqual(Array.from({ length: 250 }, (_, i) => String(259 - i)));
    t.older(50);
    await until(() => t.whole, "to the start");
    expect(said(t)).toEqual(Array.from({ length: 260 }, (_, i) => String(259 - i)));
    // An old one, that the server's newest no longer has, still changes where it's shown.
    const old = [...t.rows().values()].find((r) => r.item?.is?.said?.body === "55");
    await ok(a, "change", { thing: old?.thing ?? "", text: "fifty-five" });
    await until(() => said(t).includes("fifty-five"), "the change arrives");
    t.close();
  }, 60_000);

  test("a list goes on to its start though some of what it has is deleted", async () => {
    const at = await channel("deleted from");
    const keys: Key[] = [];
    for (let i = 0; i < 40; i++) { const key = newKey(); keys.push(key); await ok(a, "say", { place: at, text: String(i), key }); }
    const t = new Timeline(b, placeLine(at), 10);
    await until(() => t.settled && t.current, "open");
    t.older(10);
    await until(() => t.settled, "more");
    // One further back than the newest, and one of those.
    for (const i of [25, 35]) {
      await ok(a, "remove", { thing: keys[i] ?? "" });
      await until(() => !said(t).includes(String(i)), "gone");
    }
    expect(t.whole).toBe(false);
    // And all that was last asked for.
    t.older(5);
    await until(() => t.settled && said(t).length === 23, "five more");
    for (const i of [15, 16, 17, 18, 19]) await ok(a, "remove", { thing: keys[i] ?? "" });
    await until(() => said(t).length === 18, "those gone");
    for (let i = 0; i < 6 && !t.whole; i++) { t.older(10); await until(() => t.settled, "further"); }
    expect(said(t)).toEqual(Array.from({ length: 40 }, (_, i) => String(39 - i)).filter((x) => !["15", "16", "17", "18", "19", "25", "35"].includes(x)));
    t.close();
  }, 30_000);

  test("neither does one of several people's, where a thing is there for each who passed it on", async () => {
    const cy = await someone(server, "Cy");
    const c = cy.client();
    const list = newKey();
    await ok(c, "create_list", { key: list, name: "them", open: false });
    for (const who of [ana.person, ben.person]) {
      await ok(c, "follow", { place: who });
      await ok(c, "put", { thing: who, place: list, shares: false });
    }
    const post = async (n: number) => { const by = n % 2 === 0 ? a : b; await ok(by, "say", { place: by.person, text: String(n), key: newKey() }); };
    for (let i = 0; i < 25; i++) await post(i);
    const down = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => String(from - i));
    for (const line of [{ view: "feed", args: {} }, { view: "feed_of", args: { list } }] as const) {
      const start = line.view === "feed" ? 25 : 40;
      const t = new Timeline(c, line, 10);
      await until(() => t.settled && t.current, "open");
      expect(said(t)).toEqual(down(start - 1, start - 10));
      t.older(5);
      await until(() => t.settled, "more");
      expect(said(t)).toEqual(down(start - 1, start - 15));
      for (let i = start; i < start + 15; i++) await post(i);
      await until(() => said(t)[0] === String(start + 14) && t.settled, "the rest");
      // It may have gone further back than was asked, to be sure that nothing's left out.
      expect(said(t).length).toBeGreaterThanOrEqual(30);
      expect(said(t)).toEqual(down(start + 14, start + 15 - said(t).length));
      t.close();
    }
    const t = new Timeline(c, { view: "feed", args: {} }, 10);
    await until(() => t.current, "open");
    const [first] = t.rows().values();
    await ok(b, "put", { thing: first?.thing ?? "", place: b.person, shares: false });
    await until(() => said(t)[1] === said(t)[0], "passed on");
    t.close();
    await c.close();
  }, 60_000);

  test("unread counts, mentions, and being read elsewhere", async () => {
    const at = await channel("unread");
    const one = b.open("unread", { places: [at] });
    const other = ben.client();
    const two = other.open("unread", { places: [at] });
    // The server doesn't say that something's new where it gives the thing itself.
    const list = other.open("place", { place: at });
    await until(() => one.current && two.current && list.current, "open");
    const n = (v: Opened) => [v.rows.get(at)?.n ?? 0, v.rows.get(at)?.mentions ?? 0];
    await ok(a, "say", { place: at, text: "a", key: newKey() });
    await ok(a, "say", { place: at, text: "@Ben b", mentions: [ben.person], key: newKey() });
    await until(() => JSON.stringify(n(one)) === "[2,1]" && JSON.stringify(n(two)) === "[2,1]", `counted, not ${JSON.stringify(n(one))}`);
    await ok(b, "say", { place: at, text: "mine", key: newKey() });
    await Bun.sleep(200);
    const last = await a.once("place", { place: at });
    b.act("read_to", { place: at, pos: last.ok ? (last.rows[0]?.pos ?? 0) : 0 });
    expect(n(one)).toEqual([0, 0]);
    await until(() => JSON.stringify(n(two)) === "[0,0]", "the other screen too");
    one.close();
    two.close();
    list.close();
    await other.close();
  });

  test("a row changed on the way stays when its view is answered again without it", async () => {
    const event = newKey();
    await ok(a, "create_event", { place: room, name: "walk", starts: "2030-01-01T10:00:00Z", key: event });
    const v = a.open("events", { places: [room], from: "2029-01-01T00:00:00Z" });
    await until(() => v.ids.length === 1, "the event");
    await ok(b, "rsvp", { event, answer: "yes" });
    await until(() => JSON.stringify([...v.rows.values()]).includes("going yes"), "the answer");
    await ok(a, "say", { place: general, with: [event], key: newKey() });
    await Bun.sleep(300);
    expect(v.ids.length).toBe(1);
    v.close();
  });

  test("who is here, typing, and leaving", async () => {
    const ha = a.open("here", { place: general });
    const c = ben.client();
    c.open("here", { place: general });
    await until(() => ha.rows.has(ben.person), "Ben is here");
    c.tell(general, "typing", true);
    await until(() => a.passes(general, "typing").length === 1, "typing");
    expect(a.passes(general, "typing")[0]?.person).toBe(ben.person);
    c.tell(general, "typing", null);
    await until(() => a.passes(general, "typing").length === 0, "not any more");
    await c.close();
    await until(() => !ha.rows.has(ben.person), "gone");
    ha.close();
  });

  test("a file sent once is everyone's to see in the message", async () => {
    const at = await channel("files");
    const bytes = new Blob([crypto.getRandomValues(new Uint8Array(100_000))], { type: "image/png" });
    const media = newKey();
    const f = await declare(bytes, ana.ask);
    const sent: number[] = [];
    await Promise.all([ok(a, "add_media", mediaArgs(f.hash, media, { width: 10, height: 10 })), f.send((n) => { sent.push(n); })]);
    await ok(a, "say", { place: at, text: "look", with: [media], key: newKey() });
    expect(sent.at(-1)).toBe(100_000);
    const there = await b.once("place", { place: at });
    const part = there.ok ? (there.rows[0] as unknown as Row).item?.parts?.[0] : undefined;
    expect(part?.thing).toBe(media);
    expect(part?.item?.is?.media?.type).toBe("image/png");
    const got = await ben.ask(mediaPath(media));
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(new Uint8Array(await bytes.arrayBuffer()));
    const again = await declare(bytes, ana.ask);
    const twice: number[] = [];
    await again.send((n) => { twice.push(n); });
    expect(twice).toEqual([100_000]);
  });

  test("two people writing one text, one of them offline for a while", async () => {
    const at = await channel("text");
    const doc = newKey();
    await ok(a, "say", { place: at, text: "start. ", key: doc });
    await ok(a, "allow", { thing: doc, act: "write", stand: "self", who: ben.person });
    const wire = ben.wire();
    const c = ben.client({ socket: wire.socket });
    const ta = openText(a, doc, true);
    const tb = openText(c, doc, true);
    await Promise.all([ta.ready, tb.ready]);
    expect(tb.body.toJSON()).toBe("start. ");
    ta.body.insert(7, "ana ");
    await until(() => tb.body.toJSON() === "start. ana ", "it arrives");
    wire.set(true);
    tb.body.insert(tb.body.length, "ben ");
    ta.body.insert(0, "* ");
    await Bun.sleep(100);
    wire.set(false);
    c.wake();
    await until(() => ta.body.toJSON() === "* start. ana ben " && tb.body.toJSON() === ta.body.toJSON(), "both have both", 8000);
    ta.close();
    tb.close();
    await c.close();
  }, 20_000);
});
