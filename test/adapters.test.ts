import { afterAll, beforeAll, expect, test } from "bun:test";
import { apply } from "../src/adapters/adapter.ts";
import { folderOf, markdownVault, type Vault } from "../src/adapters/markdown-vault.ts";
import { blockOf } from "../src/blocks.ts";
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
  "ponds.md": "# Ponds\n\nPonds have [[frogs]]. #animals #water\n\n- [x] count the frogs\n- [ ] name them\n\n1. dip\n2. look\n\n> still water\n\n#### deep\n\n```sh\nls pond\n```\n\n---",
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
  const blocks = (page: string) => items(alice.device, alice.who, page).map((b) => blockOf(w.state(b)?.props));
  expect(blocks(id("ponds"))).toEqual([
    { type: "heading-1", text: "Ponds", checked: false },
    { type: "text", text: "Ponds have [[frogs]]. #animals #water", checked: false },
    { type: "to-do", text: "count the frogs", checked: true },
    { type: "to-do", text: "name them", checked: false },
    { type: "numbered", text: "dip", checked: false },
    { type: "numbered", text: "look", checked: false },
    { type: "quote", text: "still water", checked: false },
    { type: "heading-3", text: "deep", checked: false },
    { type: "code", text: "ls pond", checked: false },
    { type: "divider", text: "", checked: false },
  ]);
  expect(items(alice.device, alice.who, id("ponds")).every((b) => typeof w.state(b)?.props.type === "string")).toBe(true);
  expect(backlinks(alice.device, id("frogs"), "links").map(title)).toEqual(["ponds"]);
  const animals = items(alice.device, alice.who, into).find((i) => w.state(i)?.props.name === "animals") ?? "";
  expect(backlinks(alice.device, animals, "tagged").map(title).sort()).toEqual(["frogs", "ponds"]);
  expect(t.losses.map((l) => `${l.kind} ${l.source} ${l.field}`).sort()).toEqual([
    "dropped frogs.md [[sketch]]",
    "dropped frogs.md front matter",
    "dropped places/rain.md [[nowhere]]",
    "dropped places/rain.md folder",
    "dropped ponds.md ####",
    "dropped ponds.md ```sh",
    "dropped sketch.png file",
    "import-only frogs.md ![[sketch]]",
  ]);
});

test("pages written back as a markdown folder carry each block's type as its markdown, and read back as the same blocks", () => {
  const ponds = [
    { type: "heading-1", text: "Ponds", checked: false },
    { type: "text", text: "Ponds have frogs.", checked: false },
    { type: "to-do", text: "count the frogs", checked: true },
    { type: "to-do", text: "name them", checked: false },
    { type: "numbered", text: "dip", checked: false },
    { type: "numbered", text: "look", checked: false },
    { type: "quote", text: "still\nwater", checked: false },
    { type: "code", text: "ls pond", checked: false },
    { type: "divider", text: "", checked: false },
  ];
  const folder = folderOf([{ title: "ponds", blocks: ponds }, { title: "ponds", blocks: [] }, { title: "a/b", blocks: [{ type: "text", text: "x", checked: false }] }]);
  expect(Object.keys(folder)).toEqual(["ponds.md", "ponds 2.md", "a_b.md"]);
  expect(folder["ponds.md"]).toBe("# Ponds\n\nPonds have frogs.\n\n- [x] count the frogs\n- [ ] name them\n\n1. dip\n2. look\n\n> still\n> water\n\n```\nls pond\n```\n\n---\n");
  const t = markdownVault.translate({ "ponds.md": folder["ponds.md"] ?? "" }, "vault");
  const made = t.steps.filter((x) => x.ref.startsWith("block:")).map((x) => x.action(() => "id"));
  expect(made.map((a) => (a.do === "make" ? blockOf(a.props) : null))).toEqual(ponds);
});
