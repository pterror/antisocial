/** The rule between the real browser's history and the shell's tabs (public/real-history.ts), and the address mapping. */
import { expect, test } from "bun:test";
import { arrive, traverse, type Tabs } from "../public/real-history.ts";
import { addressOf, realPath } from "../public/urls.ts";

const two: Tabs = {
  tabs: [
    { id: 1, history: ["https://murmur.social/", "https://thicket.forum/"], index: 1 },
    { id: 2, history: ["https://porch.chat/"], index: 0 },
  ],
  active: 2,
};
const open = (s: Tabs, a: string): Tabs => ({ tabs: [...s.tabs, { id: 9, history: [a], index: 0 }], active: 9 });
const put = (s: Tabs, a: string): Tabs => ({ ...s, tabs: s.tabs.map((t) => (t.id === s.active ? { ...t, history: t.history.map((h, i) => (i === t.index ? a : h)) } : t)) });

test("a real entry brings back its tab at its position, switching tabs, with nothing to rewrite", () => {
  const r = traverse(two, { tab: 1, index: 0 }, "https://murmur.social/", open, put);
  expect(r.rewrite).toBe(false);
  expect(r.state.active).toBe(1);
  expect(r.state.tabs[0]?.index).toBe(0);
});

test("an entry for a closed tab opens its address in the active tab's place; one the shell didn't make opens a tab", () => {
  const gone = traverse(two, { tab: 7, index: 3 }, "https://loam.notes/", open, put);
  expect(gone.rewrite).toBe(true);
  expect(gone.state.tabs.find((t) => t.id === 2)?.history).toEqual(["https://loam.notes/"]);
  const typed = traverse(two, null, "https://loam.notes/", open, put);
  expect(typed.state.active).toBe(9);
});

test("arriving: a reload keeps the browser; a deep link in a fresh one is a single tab; a return to the account page goes to its tab", () => {
  const fresh = (a: string | null): Tabs => ({ tabs: [{ id: 1, history: [a ?? "about:newtab"], index: 0 }], active: 1 });
  expect(arrive(two, { tab: 1, index: 1 }, "https://thicket.forum/", fresh, open).active).toBe(1);
  expect(arrive(null, null, "https://thicket.forum/", fresh, open).tabs).toEqual([{ id: 1, history: ["https://thicket.forum/"], index: 0 }]);
  const withAccount: Tabs = { tabs: [...two.tabs, { id: 3, history: ["http://localhost/account"], index: 0 }], active: 1 };
  const back = arrive(withAccount, null, "http://localhost/account#signed-in", fresh, open);
  expect(back.active).toBe(3);
  expect(back.tabs.find((t) => t.id === 3)?.history).toEqual(["http://localhost/account#signed-in"]);
});

test("a tab's address and its real URL map both ways", () => {
  const base = "http://localhost";
  for (const a of ["https://murmur.social/", "https://murmur.social/@abc", "https://foo/x", "http://foo:8080/", "https://[::1]/", "https://porch.chat/s/c?x=1#y", "about:keys", `${base}/account`, `${base}/account/node/email`, `${base}/account#invite=t`]) {
    expect(addressOf(new URL(realPath(a), base))).toBe(a);
  }
  expect(realPath("https://murmur.social/")).toBe("/https/murmur.social");
  expect(realPath(`${base}/account/node/email`)).toBe("/account/node/email");
  expect(addressOf(new URL("/", base))).toBeNull();
});
