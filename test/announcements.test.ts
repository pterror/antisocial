/**
 * Discord's announcement follow, end to end over the relay: the demo node's announcement program is
 * a being that joined by an invite and acts only through HTTP with its token. A published item
 * arrives in a following channel as the program's copy with provenance; an unpublished one doesn't;
 * an edit to the source reaches the copy; unfollowing stops it; and where nobody granted the program
 * its place, the core refuses it.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { serveDemo, type Running } from "../src/server.ts";
import { buildUi } from "../src/ui.ts";
import { UI_API } from "../src/ui-api.ts";
import type { Projection, Thing } from "../src/views.ts";
import type { Announcer } from "../src/programs/announcer.ts";

let node: Running;
let base = "";
let program: Announcer;
const ids = new Map<string, string>();

beforeAll(async () => {
  const probe = Bun.serve({ port: 0, fetch: () => new Response() });
  const port = probe.port ?? 0;
  await probe.stop(true);
  base = `http://localhost:${String(port)}`;
  node = await serveDemo({ port, ui: await buildUi(), env: { PATH: process.env.PATH, ADMIN_SOCKET: `${process.env.XDG_RUNTIME_DIR ?? "/tmp"}/antisocial-announce-${String(port)}.sock` } });
  if (node.announcer == null) throw new Error("the demo started without its announcement program");
  program = node.announcer;
  const devices = (await (await fetch(`${base}/api/devices?api=${String(UI_API.speaks)}`)).json()) as { directory: { key: string; id: string }[] };
  for (const e of devices.directory) ids.set(e.key, e.id);
}, 30_000);

afterAll(async () => {
  await node.stop();
}, 30_000);

const id = (key: string): string => {
  const v = ids.get(key);
  if (v === undefined) throw new Error(`no ${key} in the directory`);
  return v;
};

const q = (device: string, as: string, extra: Record<string, string> = {}) => new URLSearchParams({ device, as, api: String(UI_API.speaks), ...extra }).toString();
const act = async (device: string, as: string, action: object) => (await (await fetch(`${base}/api/act?${q(device, as)}`, { method: "POST", body: JSON.stringify(action) })).json()) as { ok: boolean; made?: string; reason?: string };
const itemsOf = async (device: string, as: string, scope: string) => (await (await fetch(`${base}/api/project?${q(device, as, { fn: "items", scope, depth: "3" })}`)).json()) as Projection;

const DAE = ["dae's tablet", "dae"] as const;
const PRIYA = ["priya's phone", "priya"] as const;
const TOMEK = ["tomek's laptop", "tomek"] as const;

const copiesIn = async (who: readonly [string, string], channel: string): Promise<Thing[]> => {
  await act(who[0], id(who[1]), { do: "fetch", scope: channel });
  return (await itemsOf(who[0], id(who[1]), channel)).things.filter((t) => t.owner?.id === program.being);
};

/** Waits for `check` to hold, as the program acts when it hears of a change. */
async function until<T>(read: () => Promise<T>, check: (v: T) => boolean, ms = 8000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (check(v) || Date.now() > end) return v;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const textOf = (t: Thing | undefined) => (t?.typed?.kind === "message" ? t.typed.text : null);

test("a published announcement arrives in the following channel as the program's copy, with provenance, and no unpublished one does", async () => {
  const copies = await until(() => copiesIn(DAE, id("pond-news")), (c) => c.length > 0);
  expect(copies.map(textOf)).toEqual(["saturday: reservoir walk, 10am from the car park. bring a thermos ☕"]);
  const copy = copies[0];
  expect(copy?.owner).toMatchObject({ name: "pond people 🐸 #announcements", tag: "SERVER" });
  const record = (copy?.contains ?? []).find((c) => c.kind === "provenance");
  expect(record?.typed).toMatchObject({ kind: "provenance", label: "pond people 🐸 #announcements", verb: "" });
  // Published before the follow, so not sent, as Discord sends only what's published after.
  expect(copies.some((c) => textOf(c)?.includes("open for the season") === true)).toBe(false);
  // Its readers see it whether or not they read the source: Tomek reads both, and sees the same.
  expect((await copiesIn(TOMEK, id("pond-news"))).map(textOf)).toEqual(copies.map(textOf));
  // The copy was made by the program's being, a node account acting by token, not by any of the demo's devices.
  expect([id("priya"), id("dae"), id("tomek")]).not.toContain(copy?.owner?.id);
}, 30_000);

const viewOf = async (who: readonly [string, string], scope: string): Promise<Thing> => {
  await act(who[0], id(who[1]), { do: "fetch", scope });
  return (await (await fetch(`${base}/api/view?${q(who[0], id(who[1]), { scope, depth: "1" })}`)).json()) as Thing;
};

test("who follows is read by the channel's managers and the program, not by its other readers", async () => {
  const channel = await viewOf(PRIYA, id("announcements"));
  const container = channel.typed?.kind === "place" ? channel.typed.followers : undefined;
  if (container === undefined) throw new Error("the announcement channel names no followers");
  const record = (await itemsOf(DAE[0], id("dae"), container)).things.find((t) => t.kind === "follow" && t.owner?.id === id("dae"));
  if (record === undefined) throw new Error("no follow record of dae's");
  // Priya made the channel, so she manages it.
  expect((await viewOf(PRIYA, record.id)).held).toBe(true);
  // Tomek reads the channel and the followers container, and may add a record of his own, but sees no one else's.
  expect((await viewOf(TOMEK, container)).held).toBe(true);
  expect((await viewOf(TOMEK, record.id)).held).toBe(false);
  expect((await itemsOf(TOMEK[0], id("tomek"), container)).things.filter((t) => t.kind === "follow" && t.held)).toEqual([]);
  // The program reads it, since it delivers: the copy in the first test came from it.
  expect((await copiesIn(DAE, id("pond-news"))).length).toBeGreaterThan(0);
}, 30_000);

test("a copy carries the source's attachments, attached again, and is shown by the source server's icon", async () => {
  const words = "the new pond map, attached";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#4f9d5a"/></svg>`;
  const posted = await act(PRIYA[0], id("priya"), { do: "make", kind: "message", in: id("announcements"), props: { text: words, attachments: [{ prop: "file:0", name: "map.svg", type: "image/svg+xml", size: svg.length, alt: "" }] }, readers: [`read@${id("announcements")}`] });
  if (posted.made === undefined) throw new Error(`posting failed: ${String(posted.reason)}`);
  const attached = (await (await fetch(`${base}/api/attach?${q(PRIYA[0], id("priya"), { scope: posted.made, prop: "file:0", type: "image/svg+xml" })}`, { method: "POST", body: svg })).json()) as { ok: boolean };
  expect(attached.ok).toBe(true);
  expect((await act(PRIYA[0], id("priya"), { do: "relate", scope: id("announcements"), rel: "publishes", to: posted.made })).ok).toBe(true);
  const copies = await until(() => copiesIn(DAE, id("pond-news")), (c) => c.some((x) => textOf(x) === words && x.typed?.kind === "message" && x.typed.attachments.some((a) => a.ready)));
  const copy = copies.find((x) => textOf(x) === words);
  expect(copy?.typed?.kind === "message" ? copy.typed.attachments.map((a) => a.name) : []).toEqual(["map.svg"]);
  if (copy === undefined) throw new Error("no copy");
  // Dae reads the copy's file, though she can't read the source channel.
  const bytes = await fetch(`${base}/api/blob?${q(DAE[0], id("dae"), { scope: copy.id, prop: "file:0" })}`);
  expect(await bytes.text()).toBe(svg);
  // The program's byline is shown by the picture of the server the copies come from.
  expect(copy.owner?.avatar).toBeDefined();
}, 30_000);

test("publishing sends the item, and an edit to it reaches the copy", async () => {
  const draft = (await itemsOf(PRIYA[0], id("priya"), id("announcements"))).things.find((t) => textOf(t)?.startsWith("(drafting") === true);
  if (draft === undefined) throw new Error("no unpublished message in the seed");
  expect((await copiesIn(DAE, id("pond-news"))).map(textOf)).not.toContain(textOf(draft));
  expect((await act(PRIYA[0], id("priya"), { do: "relate", scope: id("announcements"), rel: "publishes", to: draft.id })).ok).toBe(true);
  const sent = await until(() => copiesIn(DAE, id("pond-news")), (c) => c.some((x) => textOf(x) === textOf(draft)));
  expect(sent.map(textOf)).toContain(textOf(draft));
  expect((await act(PRIYA[0], id("priya"), { do: "set", scope: draft.id, prop: "text", value: "next week: frog census. volunteers welcome" })).ok).toBe(true);
  const edited = await until(() => copiesIn(DAE, id("pond-news")), (c) => c.some((x) => textOf(x) === "next week: frog census. volunteers welcome"));
  expect(edited.map(textOf)).toContain("next week: frog census. volunteers welcome");
}, 30_000);

test("a follow into a place that granted the program nothing is refused by the core, and unfollowing stops copies", async () => {
  const followers = (await (await fetch(`${base}/api/view?${q(DAE[0], id("dae"), { scope: id("announcements"), depth: "0" })}`)).json()) as Thing;
  const container = followers.typed?.kind === "place" ? followers.typed.followers : undefined;
  if (container === undefined) throw new Error("the announcement channel names no followers");
  const general = (await itemsOf(DAE[0], id("dae"), id("club"))).things.find((t) => t.kind === "place.channel" && t.name === "general");
  if (general === undefined) throw new Error("no #general in the club");
  const ungranted = await act(DAE[0], id("dae"), { do: "make", kind: "follow", in: container, readers: [`read@${id("announcements")}`], relations: [{ rel: "into", to: general.id }] });
  expect(ungranted.ok).toBe(true);

  // Unfollow #pond-news: the record no longer leads there, and the program's grants there are taken back.
  const record = (await itemsOf(DAE[0], id("dae"), container)).things.find((t) => t.owner?.id === id("dae") && (t.relations ?? []).some((r) => r.rel === "into" && r.to.id === id("pond-news")));
  if (record === undefined) throw new Error("no follow record of dae's");
  expect((await act(DAE[0], id("dae"), { do: "unrelate", scope: record.id, rel: "into", to: id("pond-news") })).ok).toBe(true);
  for (const role of ["read", "write"]) expect((await act(DAE[0], id("dae"), { do: "revoke", scope: id("pond-news"), principal: program.being, role, deny: false })).ok).toBe(true);

  const before = (await copiesIn(DAE, id("pond-news"))).length;
  const later = await act(PRIYA[0], id("priya"), { do: "make", kind: "message", in: id("announcements"), props: { text: "after the unfollow" }, readers: [`read@${id("announcements")}`] });
  expect((await act(PRIYA[0], id("priya"), { do: "relate", scope: id("announcements"), rel: "publishes", to: String(later.made) })).ok).toBe(true);
  await until(() => Promise.resolve(program.refusals.length), (n) => n > 0);
  await program.idle();
  await new Promise((resolve) => setTimeout(resolve, 300));
  await program.idle();
  expect(program.refusals.map((r) => r.where)).toContain(general.id);
  expect(await copiesIn(DAE, general.id)).toEqual([]);
  expect((await copiesIn(DAE, id("pond-news"))).length).toBe(before);
}, 30_000);
