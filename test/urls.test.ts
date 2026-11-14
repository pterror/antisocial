/** The sites' domains: the old ones redirect to the ones that replaced them, path kept. */
import { expect, test } from "bun:test";
import { parseUrl, redirected, resolveTyped } from "../public/urls.ts";

test("the old domains redirect to the new ones, path kept", () => {
  expect(redirected("https://murmur.social/@abc")).toBe("https://quipline.social/@abc");
  expect(redirected("https://porch.chat/dm/x")).toBe("https://roomful.chat/dm/x");
  expect(redirected("https://loam.notes/")).toBe("https://jotter.notes/");
  expect(redirected("https://quipline.social/")).toBe("https://quipline.social/");
  expect(resolveTyped("thicket")).toBe("https://threadhouse.forum/");
  expect(resolveTyped("glimpse.photos")).toBe("https://photoloop.pics/");
  expect(parseUrl(resolveTyped("roomful")).app).toBe("chat");
});

test("what isn't an address is searched on Rummage", () => {
  expect(resolveTyped("frog census")).toBe("https://rummage.search/search?q=frog+census");
  expect(resolveTyped("frogs")).toBe("https://rummage.search/search?q=frogs");
  expect(resolveTyped("nowhere.example")).toBe("https://nowhere.example/");
  expect(resolveTyped("localhost:8080")).toBe("https://localhost:8080/");
  expect(parseUrl("https://rummage.search/search?q=frog+census&tab=people")).toEqual({ app: "search", q: "frog census", tab: "people" });
  expect(parseUrl("https://rummage.search/")).toEqual({ app: "search", q: null, tab: null });
});
