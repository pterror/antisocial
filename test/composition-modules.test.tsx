/**
 * Modules through the app's table: every preset loads with no problems; a bad entry is reported and
 * left out; and a module defined here, outside every existing file, is loaded from stored data and
 * made beside the app's own by extending the table, with no existing module, union or renderer changed.
 */
import { expect, test } from "bun:test";
import { decodeComposition, encodeComposition, PRESETS } from "../src/composition.ts";
import { load, module, type App, type Table } from "../public/space/compose.tsx";
import { MODULES } from "../public/space/modules.tsx";
import { get, type Obj } from "../public/space/options.ts";

test("every preset round-trips through JSON and loads through the app's modules", () => {
  for (const preset of Object.values(PRESETS)) {
    const back = decodeComposition(JSON.parse(JSON.stringify(encodeComposition(preset))) as Parameters<typeof decodeComposition>[0]);
    expect(back?.problems).toEqual([]);
    expect(back?.value).toEqual(preset);
    if (back) expect(load(MODULES, back.value).problems).toEqual([]);
  }
});

test("a bad entry is reported and left out; the rest is kept", () => {
  const d = decodeComposition({ preset: "x", modules: [{ module: "feed" }, { module: "nope" }, { module: "reactions", values: "lots" }, { module: "title" }, { nothing: 1 }] });
  expect(d?.problems.length).toBe(1);
  const { loaded, problems } = load(MODULES, d?.value ?? { preset: "", modules: [] });
  expect(loaded.map((l) => l.name)).toEqual(["feed", "title"]);
  expect(problems.length).toBe(2);
});

/** A module of its own: what it needs, declared here; its options; what it draws. */
interface ShoutNeeds {
  name: () => string;
}
const shout = (o: { word: string }, n: ShoutNeeds) => ({ space: [{ region: "lead" as const, draw: () => <p class="shout">{`${o.word}, ${n.name()}`}</p> }] });
const decodeShout = (o: Obj) => ({ word: get.str(o, "word", "hey") });

test("a new module is added by the app's table alone", () => {
  const table: Table = { ...MODULES, shout: module({ decode: decodeShout, make: (o, app) => shout(o, { name: () => app.me.name }) }) };
  const stored = { preset: "timeline", modules: [...(encodeComposition(PRESETS.timeline) as { modules: Obj[] }).modules, { module: "shout", word: "oi" }] };
  const c = decodeComposition(stored);
  const { loaded, problems, of } = load(table, c?.value ?? { preset: "", modules: [] });
  expect(problems).toEqual([]);
  expect(loaded.map((l) => l.name)).toContain("shout");
  const app = { me: { id: "me", name: "ana", posts: null, follows: null, notes: null } } as unknown as App;
  const made = loaded.find((l) => l.name === "shout")?.make(app, of);
  const part = made?.space?.[0];
  expect(part?.region).toBe("lead");
  expect((part?.draw()?.props as { children: string }).children).toBe("oi, ana");
  expect(load(MODULES, c?.value ?? { preset: "", modules: [] }).problems).toEqual(["module 6: no module shout"]);
});
