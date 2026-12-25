/** Pinned messages: the menu's entry, the list, and the mark beside a pinned message. */
import { expect, test } from "bun:test";
import { calls, draw, icon, press, texts, who } from "./draw.ts";
import type { Row } from "../../client/index.ts";

Object.assign(window.HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined });
const { pinning, pins, pinsOptions } = await import("../../ui/modules/pins.tsx");

const message = (thing: string): Row => ({ thing, pos: 1, item: { author: "dae", made_at: "2026-11-01T00:00:00Z", is: { said: { body: `words of ${thing}` } } } });
const needs = (may: boolean) => {
  const pin = calls<[string, boolean]>();
  const jumped: string[] = [];
  return { pin, jumped, n: { pins: () => [message("new"), { thing: "hidden", item: null as unknown as Row["item"] }, message("old")], pin: pin.run, mayPin: () => may, who, jump: (id: string) => { jumped.push(id); }, icon } };
};

test("the menu's entry pins or unpins a message, and isn't there for somebody who may not", async () => {
  const { pin, n } = needs(true);
  const entry = pinning(pinsOptions.decode({}), n);
  expect([entry(message("new"))?.label, entry(message("other"))?.label]).toEqual(["Unpin Message", "Pin Message"]);
  await entry(message("new"))?.run();
  await entry(message("other"))?.run();
  expect(pin.of).toEqual([["new", false], ["other", true]]);
  expect(entry({ thing: "c", pos: 0, item: { author: "dae", made_at: "", is: { channel: { style: "chat" } } } })).toBeNull();
  expect(pinning(pinsOptions.decode({}), needs(false).n)(message("new"))).toBeNull();
});

test("the list shows what may be seen, goes to each, and unpins for whoever may", async () => {
  const { pin, jumped, n } = needs(true);
  const host = draw(() => pins(pinsOptions.decode({}), n).draw());
  await press(host, ".pins-open");
  expect(texts(host, ".pins-card .text")).toEqual(["words of new", "words of old"]);
  await press(host, ".pins-unpin");
  expect(pin.of).toEqual([["new", false]]);
  await press(host, ".pins-jump");
  expect(jumped).toEqual(["new"]);
  const reader = draw(() => pins(pinsOptions.decode({}), needs(false).n).draw());
  await press(reader, ".pins-open");
  expect(reader.querySelector(".pins-unpin")).toBeNull();
});

test("a pinned message is marked where it's drawn, unless the options leave the mark out", () => {
  const { n } = needs(true);
  expect(draw(() => pins(pinsOptions.decode({}), n).item(message("new"), 0)).querySelector(".pin")).not.toBeNull();
  expect(draw(() => pins(pinsOptions.decode({}), n).item(message("other"), 0)).querySelector(".pin")).toBeNull();
  expect(draw(() => pins(pinsOptions.decode({ mark: "" }), n).item(message("new"), 0)).querySelector(".pin")).toBeNull();
});
