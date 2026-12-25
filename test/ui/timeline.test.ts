/** A list that goes on further back, where the server can't answer for a part of it. */
import { expect, test } from "bun:test";
import { Client, newKey, placeLine, Timeline } from "../../client/index.ts";
import type { Json } from "../../client/index.ts";
import type { Socket } from "../../client/connection.ts";

const COUNT = 10;
const ALL = 15;
const until = async (is: () => boolean, why: string): Promise<void> => {
  const end = Date.now() + 4000;
  while (!is()) {
    if (Date.now() > end) throw new Error(`never happened: ${why}`);
    await Bun.sleep(5);
  }
};

/** A place of `ALL` things, by a server that refuses the first `busy` times what's further back is asked for. */
function busyPlace(busy: number) {
  const place = newKey();
  const rows = Array.from({ length: ALL }, (_, i) => ({ thing: newKey(), pos: 1000 - i, item: { author: null, made_at: "2026-12-26T00:00:00Z" } }));
  let asked = 0;
  const socket = (): Socket => {
    const s: Socket = {
      onmessage: null,
      onclose: null,
      close: () => undefined,
      send: (t) => {
        const q = JSON.parse(t) as { open?: number; args: { before?: number; count: number } };
        if (q.open === undefined) return;
        const { before } = q.args;
        if (before !== undefined && ++asked <= busy) say({ view: q.open, refused: { code: "AN503", why: "this didn't work; it may later" } });
        else say({ view: q.open, whole: true, tail: before === undefined, rows: rows.filter((r) => before === undefined || r.pos < before).slice(0, q.args.count).map((r) => [r.thing, "1", r]) });
      },
    };
    const say = (m: Json | object) => { setTimeout(() => s.onmessage?.({ data: JSON.stringify(m) }), 0); };
    say({ hello: { now: Date.now() * 1000, ping_every: 60_000, keep: COUNT } });
    return s;
  };
  const client = new Client({ person: newKey(), socket, ask: () => Promise.reject(new Error("not asked here")) });
  return { client, asked: () => asked, open: () => new Timeline(client, placeLine(place), COUNT) };
}

test("what was refused is asked for again when the list is opened again right away", async () => {
  const at = busyPlace(1);
  const first = at.open();
  await until(() => first.current, "the newest");
  first.older(COUNT);
  first.close();
  await until(() => at.asked() === 1, "asked");
  await Bun.sleep(30);
  const again = at.open();
  again.older(COUNT);
  await until(() => again.rows().size === ALL, "all of it");
  again.close();
  await at.client.close();
});

test("what was refused isn't asked for over and over, and comes once the server can", async () => {
  const at = busyPlace(1);
  const list = at.open();
  await until(() => list.current, "the newest");
  // As a page does that wants all of it: at each change, for more.
  let looks = 0;
  list.watch(() => { if (++looks < 100) list.older(COUNT); });
  list.older(COUNT);
  await until(() => at.asked() === 1 && list.settled, "refused");
  for (let i = 0; i < 5; i++) list.older(COUNT);
  expect(looks).toBeLessThan(10);
  await until(() => list.rows().size === ALL, "all of it");
  expect(at.asked()).toBe(2);
  list.close();
  await at.client.close();
});
