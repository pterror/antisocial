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
