/**
 * Round 20's server floor end to end, over the relay and through the same HTTP API a program uses:
 * Forward carrying a picture, read as the forwarder and attached to the copy again, only when they
 * may read it; pins and the line they leave, judged by the core; and the audit log worded from a
 * space's real history.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import type { Action, Outcome } from "../src/actions.ts";
import { entriesOf, PRESETS } from "../src/composition.ts";
import { api } from "../src/http.ts";
import { make, say } from "../src/inputs.ts";
import { UI_API } from "../src/ui-api.ts";
import { audit, items, view } from "../src/views.ts";
import { decodeShareTo, share, type Sharing } from "../public/space/modules/share-to.tsx";
import { decodePins, pin } from "../public/space/modules/pins.tsx";
import { decodeAuditLog, rowsOf, words } from "../public/space/modules/audit-log.tsx";
import { fetch, net, ok, refused, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person, carol: Person, dave: Person;
let answer: (req: Request) => Promise<Response>;
const PICTURE = new TextEncoder().encode(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 4"><circle cx="2" cy="2" r="2"/></svg>`);

beforeAll(async () => {
  n = await net("alice", "bob", "carol", "dave");
  ({ alice, bob, carol, dave } = n.people as Record<"alice" | "bob" | "carol" | "dave", Person>);
  answer = api({ devices: new Map(Object.values(n.people).map((p) => [p.device.name, p.device])), directory: { entries: [] } });
});
afterAll(() => n.stop());

const url = (p: Person, path: string, extra: Record<string, string> = {}) => `http://node${path}?${new URLSearchParams({ device: p.device.name, as: p.id, api: String(UI_API.speaks), ...extra }).toString()}`;

/** What a program holding `p`'s key does to share: act, read a blob, attach bytes, each an HTTP request. */
const sharing = (p: Person): Sharing => ({
  act: async (a: Action) => (await (await answer(new Request(url(p, "/api/act"), { method: "POST", body: JSON.stringify(a) }))).json()) as Outcome,
  bytes: async (scope, prop) => {
    const r = await answer(new Request(url(p, "/api/blob", { scope, prop })));
    return r.ok ? await r.blob() : null;
  },
  attach: async (scope, prop, bytes) => (await (await answer(new Request(url(p, "/api/attach", { scope, prop, type: bytes.type }), { method: "POST", body: bytes }))).json()) as Outcome,
});

const FORWARD = decodeShareTo({ copy: ["text", "attachments"], relate: [], provenance: ["read@{into}"] });

test("a forward carries the picture by its bytes, read as the forwarder, and leaves it out when they may not read it", async () => {
  const source = await ok(alice, make("place.channel", { name: "drawings", readers: [bob.id], writers: [alice.id] }));
  const dest = await ok(alice, make("place.channel", { name: "lobby", readers: [bob.id, carol.id, dave.id], writers: [alice.id, bob.id, carol.id] }));
  const drawn = await ok(alice, say(source, "a heron", { props: { attachments: [{ prop: "file:0", name: "heron.svg", type: "image/svg+xml", size: PICTURE.length, alt: "a heron" }] } }));
  await ok(alice, { do: "attach", scope: drawn, prop: "file:0", base64: Buffer.from(PICTURE).toString("base64"), type: "image/svg+xml" });
  await n.settle();
  for (const p of [bob, carol, dave]) await fetch(p, dest);
  await fetch(bob, source);
  await fetch(bob, drawn);

  const seen = view(bob.device, bob.who, drawn, 2);
  const out = await share(FORWARD, sharing(bob), seen, { id: source, label: "#drawings" }, dest, "", "look at it");
  if (!out.ok) throw new Error(out.reason);
  expect(out.left).toEqual([]);
  await n.settle();
  await fetch(carol, out.made);
  const copy = view(carol.device, carol.who, out.made, 2);
  expect(copy.typed).toMatchObject({ kind: "message", text: "a heron", attachments: [{ prop: "file:0", name: "heron.svg", ready: true }] });
  const bytes = await answer(new Request(url(carol, "/api/blob", { scope: out.made, prop: "file:0" })));
  expect(bytes.status).toBe(200);
  expect(new Uint8Array(await bytes.arrayBuffer())).toEqual(PICTURE);
  expect(bytes.headers.get("content-type")).toBe("image/svg+xml");
  expect((await answer(new Request(url(carol, "/api/blob", { scope: drawn, prop: "file:0" })))).status).toBe(404);
  expect(items(carol.device, carol.who, dest).map((id) => view(carol.device, carol.who, id, 0).typed).flatMap((t) => (t?.kind === "message" ? [t.text] : []))).toEqual(["a heron", "look at it"]);

  // Carol can't read the source: its bytes aren't served to her, so a copy she makes has none.
  expect(view(carol.device, carol.who, drawn, 0).held).toBe(false);
  const hers = await share(FORWARD, sharing(carol), seen, null, dest, "", "");
  if (!hers.ok) throw new Error(hers.reason);
  expect(hers.left).toEqual(["heron.svg"]);
  await n.settle();
  expect(view(carol.device, carol.who, hers.made, 0).typed).toMatchObject({ kind: "message", text: "a heron", attachments: [] });
});

test("a pin is the place's relation and a line the pinner leaves; whoever may write the place pins, and no one else", async () => {
  const room = await ok(alice, make("place.channel", { name: "pins", readers: [bob.id, dave.id], writers: [alice.id, bob.id] }));
  const said = await ok(alice, say(room, "remember this"));
  await n.settle();
  for (const p of [bob, dave]) await fetch(p, room);
  const o = decodePins({});
  const as = (p: Person) => ({ act: (a: Action) => sharing(p).act(a) });
  expect(await pin(o, as(bob), room, said, true)).toMatchObject({ ok: true });
  await n.settle();
  await fetch(alice, room);
  const pinned = view(alice.device, alice.who, room, 2);
  expect(pinned.relations?.filter((r) => r.rel === "pins").map((r) => r.to.id)).toEqual([said]);
  const line = items(alice.device, alice.who, room).map((id) => view(alice.device, alice.who, id, 2)).find((t) => t.kind === "notice");
  expect(line?.typed).toEqual({ kind: "notice", verb: "pinned" });
  expect(line?.owner?.id).toBe(bob.id);
  expect(line?.relations?.find((r) => r.rel === "subject")?.to.id).toBe(said);
  expect(await refused(dave, { do: "relate", scope: room, rel: "pins", to: said })).toBe("needs write");
  expect(await pin(o, as(alice), room, said, false)).toEqual({ ok: true });
  await n.settle();
  expect(view(alice.device, alice.who, room, 2).relations?.some((r) => r.rel === "pins")).toBe(false);
});

test("the audit log is the space's own history, worded as the preset says, and read only by its readers", async () => {
  const server = await ok(alice, make("place.server", { name: "pond", readers: [bob.id, carol.id], writers: [bob.id, carol.id] }));
  const general = await ok(alice, make("place.channel", { in: server, name: "general", readers: [`read@${server}`], writers: [`write@${server}`] }));
  await ok(alice, { do: "grant", scope: server, principal: bob.id, role: "mod", until: null });
  await ok(alice, { do: "set", scope: server, prop: "name", value: "pond people" });
  const frog = await ok(alice, make("emoji", { in: server, props: { name: "frogwave" }, readers: [`read@${server}`] }));
  const said = await ok(alice, say(general, "hi"));
  await ok(alice, { do: "relate", scope: general, rel: "pins", to: said });
  await ok(alice, { do: "revoke", scope: server, principal: carol.id, role: "write", deny: false });
  await ok(alice, { do: "revoke", scope: server, principal: carol.id, role: "read", deny: false });
  await ok(alice, { do: "grant", scope: server, principal: dave.id, role: "read", until: null });
  await ok(alice, { do: "revoke", scope: server, principal: dave.id, role: "read", deny: false });
  await ok(alice, { do: "revoke", scope: server, principal: dave.id, role: "read", deny: true });
  await ok(alice, { do: "relate", scope: server, rel: "hides", to: frog });
  await n.settle();

  const entry = entriesOf(PRESETS.server).find((e) => e.module === "audit-log");
  if (entry === undefined) throw new Error("the server preset has no audit log");
  const o = decodeAuditLog(entry.options);
  const said2 = (entries: ReturnType<typeof audit>) => rowsOf(o.rules, entries, o.merge).map((r) => ({ text: words(r.rule.text, r.entry, o.roles).map((w) => w.text).join(""), detail: r.rule.detail === undefined ? "" : words(r.rule.detail, r.entry, o.roles).map((w) => w.text).join("") }));
  const lines = said2(audit(alice.device, alice.who, server, 200));
  // Ops made in the same millisecond have no order between them, so the lines are compared as a set.
  expect(lines.map((l) => l.text).sort()).toEqual([
    "alice removed the emoji :frogwave:",
    "alice banned dave",
    "alice added dave to the server",
    "alice kicked carol",
    "alice pinned a message in #general",
    "alice created the emoji :frogwave:",
    "alice updated the server name",
    "alice updated roles for bob",
    "alice created #general",
  ].sort());
  expect(lines.find((l) => l.text === "alice updated the server name")?.detail).toBe("Changed the name from pond to pond people");
  expect(lines.find((l) => l.text === "alice updated roles for bob")?.detail).toBe("Added Moderator");

  await fetch(bob, server);
  await fetch(bob, general);
  await n.settle();
  expect(said2(audit(bob.device, bob.who, server, 200)).map((l) => l.text)).toContain("alice kicked carol");
  expect(audit(dave.device, dave.who, server, 200)).toEqual([]);
});
