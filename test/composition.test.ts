/**
 * Compositions as data: every platform is a preset that survives the core's JSON and decodes back to
 * itself; a variant is a change of data; a viewer's patch lays over a space's own; bad entries are
 * reported and left out without losing the rest. Also the style model the visual editor writes with.
 */
import { expect, test } from "bun:test";
import { decodeComposition, decodePatch, encodeComposition, patched, PRESETS } from "../src/composition.ts";
import { decode } from "../src/kinds.ts";
import { removeDeclaration, rulesOf, setDeclaration } from "../public/style/model.ts";
import { fetch, net, ok, refused } from "./helpers.ts";

test("every preset round-trips through JSON and the decoder", () => {
  for (const preset of Object.values(PRESETS)) {
    const back = decodeComposition(JSON.parse(JSON.stringify(encodeComposition(preset))) as Parameters<typeof decodeComposition>[0]);
    expect(back?.problems).toEqual([]);
    expect(back?.value).toEqual(preset);
  }
});

test("a bad entry is reported and left out; the rest is kept", () => {
  const d = decodeComposition({ preset: "x", modules: [{ module: "feed" }, { module: "nope" }, { module: "reactions", values: "lots" }, { module: "title" }] });
  expect(d?.value.modules.map((m) => m.module)).toEqual(["feed", "title"]);
  expect(d?.problems.length).toBe(2);
});

test("a viewer's patch removes, replaces and adds modules over a space's composition", () => {
  const base = PRESETS.timeline;
  const p = decodePatch({ remove: ["reactions"], add: [{ module: "sort" }, { module: "composer", label: "say it", region: "trail" }] }).value;
  const out = patched(base, p);
  expect(out.modules.map((m) => m.module)).toEqual(["composer", "feed", "byline", "repost", "thread", "sort"]);
  const composer = out.modules[0];
  expect(composer?.module === "composer" ? composer.region : null).toBe("trail");
});

test("a space carries its composition and owner stylesheet in the core, and readers decode them", async () => {
  const n = await net("ana", "ben");
  const { ana, ben } = n.people as Record<"ana" | "ben", NonNullable<(typeof n.people)[string]>>;
  const forum = await ok(ana, { do: "make", kind: "community", in: null, props: { name: "f" }, relations: [], readers: [ben.id], writers: [], admins: [], until: null });
  const upOnly = { ...PRESETS.forum, modules: PRESETS.forum.modules.map((m) => (m.module === "reactions" ? { ...m, values: [1] } : m)) };
  await ok(ana, { do: "set", scope: forum, prop: "composition", value: encodeComposition(upOnly) });
  await ok(ana, { do: "set", scope: forum, prop: "style", value: ":host { --accent: green }" });
  await fetch(ben, forum);
  const s = ben.device.world.state(forum);
  const typed = s ? decode(s.kind, s.props) : null;
  expect(typed?.kind === "place" ? typed.look.composition?.value : null).toEqual(upOnly);
  expect(typed?.kind === "place" ? typed.look.style : null).toBe(":host { --accent: green }");
  // A reader can't change how it's composed. (Any writer can: the core has no permission per prop.)
  const reason = await refused(ben, { do: "set", scope: forum, prop: "composition", value: encodeComposition(PRESETS.timeline) });
  expect(reason).toContain("write");
  await n.stop();
});

test("the style model edits one declaration in place, adds to a rule, or adds a rule", () => {
  const css = ".a {\n  color: red;\n}\n";
  const apply = (t: string, c: { from: number; to: number; insert: string } | null) => (c === null ? t : t.slice(0, c.from) + c.insert + t.slice(c.to));
  const changed = apply(css, setDeclaration(css, ".a", "color", "blue"));
  expect(changed).toBe(".a {\n  color: blue;\n}\n");
  const added = apply(changed, setDeclaration(changed, ".a", "padding", "4px"));
  expect(rulesOf(added)[0]?.declarations.map((d) => `${d.property}:${d.value}`)).toEqual(["color:blue", "padding:4px"]);
  const fresh = apply(added, setDeclaration(added, ".b", "gap", "2px"));
  expect(rulesOf(fresh).map((r) => r.selector)).toEqual([".a", ".b"]);
  expect(apply(fresh, removeDeclaration(fresh, ".a", "color"))).not.toContain("color");
});
