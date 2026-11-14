/**
 * Modules through the app's table: every preset loads with no problems; a bad entry is reported
 * where it is and left out; a flat composition stored before Round 13 is placed into the tree; and a
 * module defined here, outside every existing file, is loaded from stored data and made beside the
 * app's own by extending the table, with no existing module, union or renderer changed.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";
import { createRoot } from "solid-js";
import { decodeComposition, encodeComposition, entriesOf, isRegion, PRESETS, regionNamed, standardLayout, withFlatPatch, type Composition } from "../src/composition.ts";
import { load, module, type App, type Table } from "../public/space/compose.tsx";
import { FLAT_PLACES, MODULES } from "../public/space/modules.tsx";
import { get, type Obj } from "../public/space/options.ts";
import type { Json } from "../src/actions.ts";

const empty: Composition = { preset: "", ...standardLayout() };

test("every preset round-trips through JSON and loads through the app's modules", () => {
  for (const preset of Object.values(PRESETS)) {
    const back = decodeComposition(JSON.parse(JSON.stringify(encodeComposition(preset))) as Parameters<typeof decodeComposition>[0]);
    expect(back?.problems).toEqual([]);
    expect(back?.value).toEqual(preset);
    if (back) expect(load(MODULES, back.value).problems).toEqual([]);
  }
});

test("a bad entry is reported with the entry it's about and left out; the rest is kept", () => {
  const d = decodeComposition({ preset: "x", layout: { region: "space", dir: "row", children: [{ module: "feed" }, { module: "nope" }, { module: "reactions", values: "lots" }, { region: "side", children: [{ module: "title" }, { nothing: 1 }] }] } });
  expect(d?.problems.length).toBe(1);
  const { loaded, problems } = load(MODULES, d?.value ?? empty);
  expect(loaded.map((l) => l.name)).toEqual(["feed", "title"]);
  expect(problems.map((p) => p.entry?.module)).toEqual(["nope", "reactions"]);
});

test("a flat composition from before Round 13 is placed into the standard tree, splitting what is now two modules", () => {
  const flat: Json = { preset: "server", modules: [{ module: "channels" }, { module: "feed", source: "items" }, { module: "thread", show: "panel" }, { module: "composer", region: "trail" }, { module: "byline" }] };
  const d = decodeComposition(flat, FLAT_PLACES);
  expect(d?.problems).toEqual([]);
  const c = d?.value ?? empty;
  const names = (region: string) => (regionNamed(c.layout, region) ?? regionNamed(c.item, region))?.children.filter((n) => !isRegion(n)).map((n) => (isRegion(n) ? "" : n.module));
  expect(names("nav")).toEqual(["channels"]);
  expect(names("items")).toEqual(["feed"]);
  expect(names("trail")).toEqual(["composer"]);
  expect(names("aside")).toEqual(["thread-panel"]);
  expect(names("foot")).toEqual(["thread"]);
  expect(names("head")).toEqual(["byline"]);
  expect(load(MODULES, c).problems).toEqual([]);
  expect(decodeComposition(flat)?.problems).toContain("a flat composition needs the app to place its modules");
});

test("a person's patch from before Round 13 still removes, replaces and adds modules over the tree", () => {
  const out = withFlatPatch(PRESETS.timeline, { remove: ["reactions"], add: [{ module: "sort" }, { module: "composer", label: "say it" }] }, FLAT_PLACES).value;
  const modules = entriesOf(out).map((e) => e.module);
  expect(modules).not.toContain("reactions");
  expect(modules).toContain("sort");
  expect(entriesOf(out).find((e) => e.module === "composer")?.options.label).toBe("say it");
});

/** A module of its own: what it needs, declared here; its options; what it draws. */
interface ShoutNeeds {
  name: () => string;
}
const shout = (o: { word: string }, n: ShoutNeeds) => ({ draw: () => <p class="shout">{`${o.word}, ${n.name()}`}</p> });
const decodeShout = (o: Obj) => ({ word: get.str(o, "word", "hey") });

test("a new module is added by the app's table alone", () => {
  const table: Table = { ...MODULES, shout: module({ decode: decodeShout, make: (o, app) => shout(o, { name: () => app.me.name }) }) };
  const base = encodeComposition(PRESETS.timeline) as { layout: { children: Obj[] } };
  const stored = { ...base, layout: { ...base.layout, children: [...base.layout.children, { module: "shout", word: "oi" }] } };
  const c = decodeComposition(stored);
  const { loaded, problems, of } = load(table, c?.value ?? empty);
  expect(problems).toEqual([]);
  expect(loaded.map((l) => l.name)).toContain("shout");
  const app = { me: { id: "me", name: "ana", posts: null, follows: null, notes: null } } as unknown as App;
  const made = loaded.find((l) => l.name === "shout")?.make(app, of);
  const window = new Window({ url: "http://localhost/" });
  // Bun has no DOM: what Solid draws with comes from happy-dom.
  const scope = globalThis as unknown as Record<string, unknown>;
  scope.document ??= window.document;
  const drawn = createRoot((dispose) => {
    const el = made?.draw?.();
    const text = el instanceof window.HTMLElement ? el.textContent : null;
    dispose();
    return text;
  });
  expect(drawn).toBe("oi, ana");
  expect(load(MODULES, c?.value ?? empty).problems.map((p) => p.message)).toEqual(["no module shout"]);
});
