import { afterAll, beforeAll, expect, test } from "bun:test";
import { apply } from "../src/adapters/adapter.ts";
import { markdownVault, type Vault } from "../src/adapters/markdown-vault.ts";
import { make } from "../src/inputs.ts";
import { backlinks, items } from "../src/views.ts";
import { net, ok, type Net, type Person } from "./helpers.ts";

let n: Net;
let alice: Person;
beforeAll(async () => {
  n = await net("alice");
  ({ alice } = n.people as Record<"alice", Person>);
});
afterAll(() => n.stop());

/** Synthetic; written for this test. */
const vault: Vault = {
  "frogs.md": "---\nstatus: draft\nnot a pair\n---\nFrogs live in [[ponds]] and like [[rain|the rain]]. #animals\n![[sketch]]",
  "ponds.md": "Ponds have [[frogs]]. #animals #water",
  "places/rain.md": "Wet. See [[nowhere]].",
  "sketch.png": "binary",
};

test("a markdown folder imports as pages, links and tags, and says what it lost", async () => {
  const into = await ok(alice, make("vault", { name: "imported" }));
  const t = markdownVault.translate(vault, into);
  const result = await apply(alice.device, alice.id, t);
  expect(result.ok).toBe(true);
  const w = alice.device.world;
  const title = (id: string) => w.state(id)?.props.title;
  const pages = items(alice.device, alice.who, into).filter((i) => w.state(i)?.kind === "page");
  expect(pages.map(title).sort()).toEqual(["frogs", "ponds", "rain"]);
  const id = (name: string) => pages.find((p) => title(p) === name) ?? "";
  expect(w.state(id("frogs"))?.props.status).toBe("draft");
  expect(w.state(id("ponds"))?.props.body).toBe("Ponds have [[frogs]]. #animals #water");
  expect(backlinks(alice.device, id("frogs"), "links").map(title)).toEqual(["ponds"]);
  const animals = items(alice.device, alice.who, into).find((i) => w.state(i)?.props.name === "animals") ?? "";
  expect(backlinks(alice.device, animals, "tagged").map(title).sort()).toEqual(["frogs", "ponds"]);
  expect(t.losses.map((l) => `${l.kind} ${l.source} ${l.field}`).sort()).toEqual([
    "dropped frogs.md [[sketch]]",
    "dropped frogs.md front matter",
    "dropped places/rain.md [[nowhere]]",
    "dropped places/rain.md folder",
    "dropped sketch.png file",
    "import-only frogs.md ![[sketch]]",
  ]);
});
