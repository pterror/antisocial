/** Forwarding a message, and what a forwarded one says of where it's from. */
import { expect, test } from "bun:test";
import { calls, draw, fill, icon, press, submit, texts } from "./draw.ts";
import type { Row } from "../../client/index.ts";

const { shareTo, shareToOptions } = await import("../../ui/modules/share-to.tsx");
const { provenance, provenanceOptions } = await import("../../ui/modules/provenance.tsx");

const made_at = "2026-11-01T00:00:00Z";
const pond = { id: "server", name: "pond", picture: "/icon/pond" };
const places = [{ id: "general", name: "general", picture: null, within: pond }, { id: "pets", name: "pets", picture: null, within: pond }, { id: "dm", name: "tomek", picture: "/avatar/tomek", within: null }];
const source: Row = { thing: "src", pos: 1, item: { author: "dae", made_at, is: { said: { body: "a heron" } }, parts: [{ thing: "f", pos: 0, item: { author: "dae", made_at, is: { named: { name: "heron.svg" }, media: { type: "image/svg+xml", size: 3, arrived: 3 } } } }] } };
const dialog = () => {
  const forward = calls<[string, string]>();
  const say = calls<[string, string]>();
  const o = shareToOptions.decode({ label: "Forward", heading: "Forward To", note: "Add an optional message...", many: 2 });
  const host = draw(() => shareTo(o, { places: () => places, sharing: () => "src", thing: () => () => source, open: () => undefined, close: () => undefined, forward: forward.run, say: say.run, crosspost: say.run, icon }).draw());
  return { host, forward, say };
};
const names = (host: HTMLElement) => texts(host, ".share-to-place-words");

test("Forward searches places with their server's name, sends to several with a note, and says where it went", async () => {
  const { host, forward, say } = dialog();
  expect(names(host)).toEqual(["generalpond", "petspond", "tomek"]);
  expect([...host.querySelectorAll(".share-to-place img")].map((i) => i.getAttribute("src"))).toEqual(["/icon/pond", "/icon/pond", "/avatar/tomek"]);
  expect(texts(host, ".share-to-preview")[0]).toContain("heron.svg");
  await fill(host, ".share-to-search input", "pe");
  expect(names(host)).toEqual(["petspond"]);
  await press(host, ".share-to-place input");
  await fill(host, ".share-to-search input", "");
  await press(host, ".share-to-place:nth-child(3) input");
  expect(host.querySelector<HTMLInputElement>(".share-to-place:not([data-chosen]) input")?.disabled).toBe(true);
  await fill(host, ".share-to-note", "look");
  await submit(host, ".share-to-body");
  expect(forward.of).toEqual([["src", "pets"], ["src", "dm"]]);
  expect(say.of).toEqual([["pets", "look"], ["dm", "look"]]);
  expect(texts(host, ".share-to-done")).toEqual(["Sent to #pets · pond and tomek."]);
});

test("a refused forward says why, sends no note, and leaves the place chosen", async () => {
  const { host, forward, say } = dialog();
  forward.answer({ ok: false, reason: "You can't post there." });
  await press(host, ".share-to-place input");
  await fill(host, ".share-to-note", "look");
  await submit(host, ".share-to-body");
  expect(host.textContent).toContain("You can't post there.");
  expect(say.of).toEqual([]);
  expect(host.querySelectorAll(".share-to-place[data-chosen]").length).toBe(1);
});

test("a forwarded message says where it's from, and goes to the original for whoever may see it", async () => {
  const went: string[] = [];
  const row = (refers: { how: string; to: string }[]): Row => ({ thing: "m", pos: 1, item: { author: "dae", made_at, is: { said: { body: "a heron" }, forwarded: [{ source: "general", at: made_at }] } as never, refers } });
  const p = provenance(provenanceOptions.decode({}), { goTo: (id) => { went.push(id); }, icon });
  const host = draw(() => p.item(row([{ how: "forward", to: "src" }])));
  expect(texts(host, ".provenance-label")).toEqual(["general"]);
  await press(host, ".provenance-open");
  expect(went).toEqual(["src"]);
  expect(draw(() => p.item(row([]))).querySelector(".provenance-open")).toBeNull();
  expect(draw(() => p.item(source)).querySelector(".provenance")).toBeNull();
});
