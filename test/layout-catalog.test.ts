/** The catalog describes exactly the app's modules, and each module's options are one record that both decodes and describes. */
import { expect, test } from "bun:test";
import { CATALOG } from "../public/space/catalog.ts";
import { MODULES } from "../public/space/modules.tsx";
import { options, opt } from "../public/space/options.ts";

test("every module in the table is described for people, and nothing else is", () => {
  expect(Object.keys(CATALOG).sort()).toEqual(Object.keys(MODULES).sort());
  for (const [name, d] of Object.entries(CATALOG)) {
    expect(d.label.length, name).toBeGreaterThan(0);
    expect(d.description.length, name).toBeGreaterThan(0);
  }
});

test("a module's described options decode stored options and fall back to what the description says", () => {
  const o = options({ show: opt.choice(["count", "score"] as const, "count"), limit: opt.intOrNone(), values: opt.values([1]) });
  expect(o.decode({})).toEqual({ show: "count", limit: null, values: [1] });
  expect(o.decode({ show: "score", limit: 3, values: ["a", 2] })).toEqual({ show: "score", limit: 3, values: ["a", 2] });
  expect(() => o.decode({ show: "loud" })).toThrow("show must be one of count, score");
  expect(o.fields.show.kind).toBe("choice");
  for (const d of Object.values(CATALOG)) for (const [k, f] of Object.entries(d.fields)) expect(() => f.read({}, k)).not.toThrow();
});
