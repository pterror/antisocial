/** A text written together, in the cases a page meets: an empty one, one made offline, a lot at once, and one that may not be written in. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import * as Y from "yjs";
import { memoryStore, newKey, type Client, type Key } from "../../client/index.ts";
import { editOf, openText } from "../../client/text.ts";
import { CLEANUP_MS, canRun, someone, startServer, until, type Server, type Someone, type Wire } from "./server.ts";

describe.skipIf(!canRun)("a text written together", () => {
  let server: Server;
  let ana: Someone & { wire: () => Wire };
  let ben: Someone & { wire: () => Wire };
  let a: Client;
  let b: Client;
  let room: Key;
  const ok = async (c: Client, act: string, args: Parameters<Client["act"]>[1]) => {
    const o = await c.act(act, args).done;
    if (!o.ok) throw new Error(`${act}: ${o.why}`);
  };
  const words = async (text = "", others = true) => {
    const key = newKey();
    await ok(a, "say", { place: room, text, key });
    if (others) await ok(a, "allow", { thing: key, act: "write", stand: "self", who: ben.person });
    return key;
  };

  beforeAll(async () => {
    server = await startServer();
    [ana, ben] = await Promise.all([someone(server, "Ana"), someone(server, "Ben")]);
    [a, b] = [ana.client(), ben.client()];
    room = newKey();
    await ok(a, "create_community", { name: "Room", key: room });
    const code = newKey();
    await ok(a, "make_invite", { place: room, code });
    await ok(b, "use_invite", { code });
  }, 30_000);
  afterAll(async () => {
    await Promise.all([a.close(), b.close()]);
    await server.close();
  }, CLEANUP_MS);

  test("an empty one can be written in by two at once", async () => {
    const thing = await words();
    const [ta, tb] = [openText(a, thing, true), openText(b, thing, true)];
    await Promise.all([ta.ready, tb.ready]);
    ta.body.insert(0, "a");
    tb.body.insert(0, "b");
    await until(() => ta.body.length === 2 && ta.body.toJSON() === tb.body.toJSON(), "both have both");
    ta.close();
    tb.close();
  });

  test("one made offline can be opened and written in at once, and is there when they're back", async () => {
    const wire = ana.wire();
    const c = ana.client({ socket: wire.socket });
    await until(() => c.status === "live", "live");
    wire.set(true);
    await until(() => c.status !== "live", "noticed");
    const [place, thing] = [newKey(), newKey()];
    c.act("create_channel", { place: room, name: "page", key: place });
    c.act("say", { place, text: "", quiet: true, key: thing });
    c.act("refer_to", { thing: place, target: thing, how: "text" });
    const page = c.open("thing", { things: [place] });
    expect(JSON.stringify(page.rows.get(place))).toContain(thing);
    const t = openText(c, thing, true);
    await t.ready;
    t.body.insert(0, "written on a train");
    await Bun.sleep(100);
    const again = openText(c, thing, true);
    await again.ready;
    expect(again.body.toJSON()).toBe("written on a train");
    wire.set(false);
    c.wake();
    await until(() => c.waiting === 0 && page.current, "sent");
    const other = openText(a, thing, true);
    await other.ready;
    expect(other.body.toJSON()).toBe("written on a train");
    for (const x of [t, again, other]) x.close();
    await c.close();
  });

  test("more than fits in one message arrives, in several", async () => {
    const thing = await words();
    const [ta, tb] = [openText(a, thing, true), openText(b, thing, true)];
    await Promise.all([ta.ready, tb.ready]);
    for (let i = 0; i < 8; i++) ta.body.insert(ta.body.length, `${String(i)}${"x".repeat(200_000)}`);
    await until(() => tb.body.length === ta.body.length && a.waiting === 0, "all of it", 10_000);
    expect(ta.refusal).toBeNull();
    ta.close();
    tb.close();
  }, 20_000);

  test("who may not write is told, and reads what others write", async () => {
    const thing = await words("ana's", false);
    const tb = openText(b, thing, false);
    await tb.ready;
    expect(tb.body.toJSON()).toBe("ana's");
    const ta = openText(a, thing, true);
    await ta.ready;
    ta.body.insert(5, " own");
    await until(() => tb.body.toJSON() === "ana's own", "it arrives");
    tb.body.insert(0, "ben was here. ");
    await until(() => tb.refusal !== null, "refused");
    expect(ta.body.toJSON()).toBe("ana's own");
    ta.close();
    tb.close();
  });

  test("what's refused with a note is kept with it, over an end, until it's let go; without one it isn't", async () => {
    const thing = await words("ana's", false);
    const store = memoryStore();
    const first = ben.client({ store });
    const refused = await first.act("rename", { thing: room, name: "Ben's" }, { note: { about: "the room" } }).done;
    expect(refused.ok).toBe(false);
    expect((await first.act("rename", { thing: room, name: "Ben's" }).done).ok).toBe(false);
    const text = openText(first, thing, true, () => ({ about: "words" }));
    await text.ready;
    text.body.insert(0, "ben was here. ");
    await text.over;
    text.close();
    await first.close();
    const again = ben.client({ store });
    await until(() => again.refused.length === 2, "both are there");
    expect(again.refused.map((q) => [q.act, q.note, q.refused?.code])).toEqual([["rename", { about: "the room" }, "AN403"], ["merge", { about: "words" }, "AN403"]]);
    expect(again.waiting).toBe(0);
    again.letGo(again.refused.map((q) => q.request));
    await again.close();
    const last = ben.client({ store });
    await until(() => last.status === "live", "live");
    expect(last.refused).toEqual([]);
    await last.close();
  });

  test("what's written is sent however long it waited, and nothing else is", async () => {
    const thing = await words("", true);
    const store = memoryStore();
    const doc = new Y.Doc();
    doc.getText("body").insert(0, "written long ago");
    const old = { person: ben.person, at: Date.now() - 400 * 86_400_000 };
    await store.putAct({ ...old, request: crypto.randomUUID(), act: "merge", args: { thing, edit: editOf(doc) }, n: 1 });
    await store.putAct({ ...old, request: crypto.randomUUID(), act: "say", args: { place: room, text: "hello?", key: newKey() }, n: 2 });
    const c = ben.client({ store });
    const why: string[] = [];
    c.onRefused((r) => { why.push(`${r.act} ${r.code}`); });
    await until(() => c.status === "live" && c.waiting === 0, "sent", 3000);
    expect(why).toEqual(["say AN410"]);
    const t = openText(a, thing, true);
    await until(() => t.body.toJSON() === "written long ago", "it's there", 1500);
    t.close();
    await c.close();
  });
});
