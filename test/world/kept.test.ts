/**
 * Nothing written is lost when the program ends, however slow what it's kept in is, and nothing is
 * shown as if it were all there while it isn't known yet. Needs what `server.ts` needs.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { memoryStore, newKey, type Client, type Key, type Row, type Store } from "../../client/index.ts";
import { openText, type Together } from "../../client/text.ts";
import { CLEANUP_MS, canRun, someone, startServer, until, type Server, type Someone, type Wire } from "./server.ts";

setDefaultTimeout(60_000);

/**
 * A slow disk, and a store on it for each time the program runs: each thing asked is done in turn,
 * after a while. `end` is the program ending, after which nothing more is taken; what was asked by
 * then is still done, before anything the next one asks, as a browser does.
 */
function slow(ms: () => number): () => Store & { end: () => void } {
  const on = memoryStore();
  let last: Promise<unknown> = Promise.resolve();
  return () => {
    let ended = false;
  const never = new Promise<never>(() => undefined);
  const turn = <T>(fn: () => Promise<T>): Promise<T> => {
    if (ended) return never;
    const mine = last.then(() => Bun.sleep(ms())).then(fn);
    last = mine.catch(() => undefined);
    return mine;
  };
  return {
    acts: (p) => turn(() => on.acts(p)),
    putAct: (q, o) => turn(() => on.putAct(q, o)),
    view: (k) => turn(() => on.view(k)),
    save: (v, d) => turn(() => on.save(v, d)),
    files: (p) => turn(() => on.files(p)),
    putFile: (f) => turn(() => on.putFile(f)),
    dropFile: (p, h, over) => turn(() => on.dropFile(p, h, over)),
    holdFile: (p, h) => on.holdFile(p, h),
    isHeldElsewhere: (p, h) => on.isHeldElsewhere(p, h),
    tell: (t) => { on.tell(t); },
    onTold: (fn) => on.onTold(fn),
    forget: (p) => turn(() => on.forget(p)),
    end: () => { ended = true; },
  };
  };
}
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

describe.skipIf(!canRun)("what's kept here", () => {
  let server: Server;
  let ana: Someone & { wire: () => Wire };
  let a: Client;
  let room: Key;
  beforeAll(async () => {
    server = await startServer();
    ana = await someone(server, "Ana");
    a = ana.client();
    room = newKey();
    const made = await a.act("create_community", { name: "pond", open: true, channels: ["general"], key: room }).done;
    if (!made.ok) throw new Error(made.why);
  });
  afterAll(async () => {
    await a.close();
    await server.close();
  }, CLEANUP_MS);

  test("a page made and written on is all there after any end, with a connection or without, and is never shown with less", async () => {
    const seeds = Number(process.env.SEEDS ?? 12);
    const one = async (seed: number) => {
      const r = random(seed);
      const disk = slow(() => r() * 120);
      const [page, words] = [newKey(), newKey()];
      let typed = "";
      for (let life = 0; life < 4; life++) {
        const store = disk();
        const wire = ana.wire();
        wire.cut = life > 0 && r() < 0.6;
        const c = ana.client({ socket: wire.socket, store });
        if (life === 0) {
          // As a page is made: with a name it's then given another of.
          c.act("create_channel", { place: room, name: "Untitled", key: page });
          c.act("say", { place: page, text: "", quiet: true, key: words });
          c.act("refer_to", { thing: page, target: words, how: "text" });
          c.act("rename", { thing: page, name: "kept" });
        }
        const shown = c.open("thing", { things: [page] });
        let early = "";
        shown.watch(() => {
          const name = (shown.rows.get(page) as unknown as Row | undefined)?.item?.is?.named?.name;
          if (shown.state === "ready" && name !== "kept") early = `named ${JSON.stringify(name)}`;
        });
        const t: Together = openText(c, words, true);
        let ready = false;
        void t.ready.then(() => { ready = true; });
        const why = `seed ${String(seed)}, life ${String(life)}, ${wire.cut ? "offline" : "online"}`;
        await until(() => ready, `${why}: the words are known`, 15_000);
        if (t.body.toJSON() !== typed) throw new Error(`${why}: ${JSON.stringify(t.body.toJSON())} and not ${JSON.stringify(typed)}`);
        for (let i = 0, n = 3 + Math.floor(r() * 12); i < n; i++) {
          const letter = String.fromCharCode(97 + (typed.length % 26));
          t.body.insert(t.body.length, letter);
          typed += letter;
          if (r() < 0.7) await Bun.sleep(r() * 90);
          if (r() < 0.1) wire.set(true);
        }
        if (r() < 0.3) await Bun.sleep(r() * 1500);
        await until(() => shown.state === "ready", `${why}: the page is known`, 15_000);
        if (early !== "") throw new Error(`${why}: ${early}`);
        // Right after a key, with whatever is still under way.
        store.end();
        wire.set(true);
        void c.close();
        await Bun.sleep(1);
      }
      const c = ana.client({ store: disk() });
      const t = openText(c, words, true);
      await t.ready;
      await until(() => c.status === "live" && c.waiting === 0, `seed ${String(seed)}: all is sent`, 15_000);
      t.close();
      await c.close();
      const seen = await a.once("thing", { things: [page] });
      if (!seen.ok) throw new Error(seen.why);
      const there = openText(a, words, false);
      await there.ready;
      expect([seed, there.body.toJSON(), (seen.rows as unknown as Row[])[0]?.item?.is?.named?.name]).toEqual([seed, typed, "kept"]);
      there.close();
    };
    const all = await Promise.allSettled(Array.from({ length: seeds }, (_, i) => one(i + 1)));
    const wrong = all.flatMap((x) => (x.status === "rejected" ? [String(x.reason)] : []));
    expect(wrong).toEqual([]);
  });

  test("a text stays stored as it stood while any of what was refused in it is still to be told, also when some of it is let go in another tab", async () => {
    const store = memoryStore();
    const wire = ana.wire();
    const c = ana.client({ store, socket: wire.socket });
    const [thing, note] = [newKey(), { page: room, name: "a page" }];
    await c.act("say", { place: room, text: "as it stood", key: thing }).done;
    const text = c.open("text", { thing });
    await until(() => text.state === "ready" && text.current && c.waiting === 0, "it's read");
    await c.save();
    const key = `${ana.person} text ${JSON.stringify({ thing })}`;
    expect(await store.view(key)).toBeDefined();
    wire.set(true);
    await until(() => c.status !== "live", "it's cut off");
    for (const edit of ["AAA=", "AAA="]) c.act("merge", { thing, edit }, { note });
    expect((await a.act("remove", { thing }).done).ok).toBe(true);
    wire.set(false);
    c.wake();
    await until(() => c.refused.length === 2 && text.state === "refused", "it's refused");
    const other = ana.client({ store });
    await until(() => other.refused.length === 2, "it's known in another tab");
    const [one, two] = c.refused.map((q) => q.request);
    other.letGo([one ?? ""]);
    expect(c.refused.map((q) => q.request)).toEqual([two ?? ""]);
    await c.save();
    expect(await store.view(key)).toBeDefined();
    other.letGo([two ?? ""]);
    expect([c.refused, other.refused]).toEqual([[], []]);
    await c.save();
    expect([await store.view(key), await store.acts(ana.person)]).toEqual([undefined, []]);
    await other.close();
    await c.close();
  });

  test("what's open all along is written down again as others are, so that the store doesn't let it go for being old", async () => {
    const on = memoryStore();
    const at = new Map<string, number>();
    let n = 0;
    const store: Store = { ...on, save: (views, d) => { for (const [key, v] of views) if (v !== null) at.set(key, ++n); return on.save(views, d); } };
    const c = ana.client({ store });
    const list = c.open("holds", { place: room });
    await until(() => list.current, "the list");
    await c.save();
    for (let i = 0; i < 6; i++) {
      const others = Array.from({ length: 50 }, (_, j) => c.open("may", { thing: room, acts: ["write", `${String(i)} ${String(j)}`] }));
      await until(() => others.every((v) => v.state !== "waiting"), "others", 15_000);
      await c.save();
      for (const v of others) v.close();
    }
    const [name] = [...at].filter(([key]) => key.includes(" holds "));
    expect(n).toBeGreaterThan(300);
    expect(n - (name?.[1] ?? 0)).toBeLessThan(200);
    await c.close();
  });
});
