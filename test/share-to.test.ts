/**
 * Sharing an item into another place is made of the same parts in every variant: a new item, the
 * props it copies, relations to the source, and a provenance record with readers of its own. A
 * reader of the copy sees what was copied; the record only if its readers include them; the source
 * only if the source's own readers do.
 */
import { afterAll, beforeAll, expect, test } from "bun:test";
import { make, say } from "../src/inputs.ts";
import { view } from "../src/views.ts";
import { shareActions, shareToOptions } from "../public/space/modules/share-to.tsx";
import { fetch, net, ok, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person, bob: Person, carol: Person;
let source = "";
let secret = "";
let open = "";
let staff = "";
beforeAll(async () => {
  n = await net("alice", "bob", "carol");
  ({ alice, bob, carol } = n.people as Record<"alice" | "bob" | "carol", Person>);
  // Alice's announcements, which Bob can read and Carol can't; a channel both can read; one only Bob can.
  secret = await ok(alice, make("place.channel", { name: "announcements", readers: [bob.id], writers: [alice.id] }));
  open = await ok(alice, make("place.channel", { name: "lobby", readers: [bob.id, carol.id], writers: [alice.id, bob.id] }));
  staff = await ok(alice, make("place.channel", { name: "staff", readers: [bob.id], writers: [alice.id] }));
  source = await ok(alice, say(secret, "the pond opens at nine"));
  for (const p of [bob, carol]) await fetch(p, open);
  await fetch(bob, staff);
  await fetch(bob, secret);
});
afterAll(() => n.stop());

const share = async (o: Record<string, string[] | string | boolean>, into: string, provenanceIn: string | null = null) => {
  const s = view(alice.device, alice.who, source, 2);
  const { item, provenance } = shareActions(shareToOptions.decode(o as never), s, { id: secret, label: "#announcements" }, into, "");
  const made = await ok(alice, item);
  const record = provenance(made);
  if (record !== null) await ok(alice, provenanceIn === null ? record : { ...record, readers: [`read@${provenanceIn}`] });
  await n.settle();
  for (const p of [bob, carol]) await fetch(p, made);
  return made;
};

test("a copy with provenance: its readers see the copied words and where they came from, and the source only if they may read it", async () => {
  const copy = await share({ copy: ["text"], relate: [], provenance: ["read@{into}"] }, open);
  const seen = view(carol.device, carol.who, copy, 2);
  expect(seen.typed?.kind === "message" ? seen.typed.text : "").toBe("the pond opens at nine");
  const record = (seen.contains ?? []).find((c) => c.kind === "provenance");
  expect(record?.typed).toMatchObject({ kind: "provenance", label: "#announcements" });
  expect(view(carol.device, carol.who, source, 0).held).toBe(false);
  expect(view(bob.device, bob.who, source, 0).held).toBe(true);
});

test("source details can be narrower than the copy: a reader outside them sees the copy alone", async () => {
  const copy = await share({ copy: ["text"], relate: [], provenance: ["read@{into}"] }, open, staff);
  expect((view(carol.device, carol.who, copy, 2).contains ?? []).some((c) => c.kind === "provenance" && c.held)).toBe(false);
  expect((view(bob.device, bob.who, copy, 2).contains ?? []).some((c) => c.kind === "provenance" && c.held)).toBe(true);
});

test("a reference copies nothing: the new item only relates to the source, whose readers decide", async () => {
  const ref = await share({ copy: [], relate: ["includes"], provenance: [] }, open);
  const seen = view(carol.device, carol.who, ref, 2);
  expect(seen.typed?.kind === "message" ? seen.typed.text : "x").toBe("");
  expect(seen.relations?.some((r) => r.rel === "includes" && r.to.id === source)).toBe(true);
  expect((seen.contains ?? []).some((c) => c.kind === "provenance")).toBe(false);
});
