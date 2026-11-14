/** A notes block as every reader reads it: its type and state from its props, blocks stored before with their type as markdown in their text, and markdown at the edges. */
import { expect, test } from "bun:test";
import { blockOf, blockProps, blocksOf, documentOf, fromMarkdown, toMarkdown, typed } from "../src/blocks.ts";
import { markdownOf } from "../public/things.ts";

test("a block's type and whether it's done are its props, whatever its text says", () => {
  expect(blockOf({ type: "to-do", text: "# milk", checked: true })).toEqual({ type: "to-do", text: "# milk", checked: true });
  expect(blockOf({ type: "heading-1", text: "Title" })).toEqual({ type: "heading-1", text: "Title", checked: false });
  expect(typed({ type: "text", text: "" })).toBe(true);
  expect(blockProps({ type: "to-do", text: "milk", checked: false })).toEqual({ type: "to-do", text: "milk" });
});

test("a block stored with no type is read by the markdown at its start, which it doesn't keep", () => {
  const read = (text: string) => blockOf({ text });
  expect(typed({ text: "# Title" })).toBe(false);
  expect(read("# Title")).toEqual({ type: "heading-1", text: "Title", checked: false });
  expect(read("### Three")).toMatchObject({ type: "heading-3", text: "Three" });
  expect(read("##### Five")).toMatchObject({ type: "heading-3", text: "Five" });
  expect(read("- [x] milk")).toEqual({ type: "to-do", text: "milk", checked: true });
  expect(read("- [ ] eggs")).toEqual({ type: "to-do", text: "eggs", checked: false });
  expect(read("* item")).toMatchObject({ type: "bulleted", text: "item" });
  expect(read("2. second")).toMatchObject({ type: "numbered", text: "second" });
  expect(read("> said\n> twice")).toMatchObject({ type: "quote", text: "said\ntwice" });
  expect(read("```js\nx = 1\n```")).toMatchObject({ type: "code", text: "x = 1" });
  expect(read("***")).toEqual({ type: "divider", text: "", checked: false });
  expect(read("plain, with #tag and - dash")).toEqual({ type: "text", text: "plain, with #tag and - dash", checked: false });
  expect(read("#nospace")).toMatchObject({ type: "text", text: "#nospace" });
});

test("a typed block as markdown reads back as the same block", () => {
  for (const b of [
    { type: "heading-2", text: "Two", checked: false },
    { type: "to-do", text: "done", checked: true },
    { type: "bulleted", text: "one", checked: false },
    { type: "quote", text: "a\nb", checked: false },
    { type: "code", text: "has ``` inside", checked: false },
    { type: "divider", text: "", checked: false },
    { type: "text", text: "words", checked: false },
  ]) expect(fromMarkdown(toMarkdown(b))).toEqual(b);
  expect(toMarkdown({ type: "numbered", text: "x", checked: false }, 3)).toBe("3. x");
  expect(toMarkdown({ type: "callout", text: "a type markdown has no form for", checked: false })).toBe("a type markdown has no form for");
});

test("a markdown document splits into its blocks, and blocks join back with list items together", () => {
  const md = "# Title\n\nfirst line\nsecond line\n- a\n- b\n> q1\n> q2\n```\ncode\n\nmore\n```\n---\nend";
  expect(blocksOf(md)).toEqual(["# Title", "first line\nsecond line", "- a", "- b", "> q1\n> q2", "```\ncode\n\nmore\n```", "---", "end"]);
  expect(documentOf(blocksOf(md).map(fromMarkdown))).toBe("# Title\n\nfirst line\nsecond line\n\n- a\n- b\n\n> q1\n> q2\n\n```\ncode\n\nmore\n```\n\n---\n\nend");
  expect(documentOf([{ type: "numbered", text: "a", checked: false }, { type: "numbered", text: "b", checked: false }, { type: "text", text: "c", checked: false }, { type: "numbered", text: "d", checked: false }])).toBe("1. a\n2. b\n\nc\n\n1. d");
});

test("a markdown reader draws a block's type as its markdown, typed or stored before", () => {
  expect(markdownOf({ id: "a", held: true, kind: "block", typed: { kind: "block", text: "milk" }, props: { type: "to-do", text: "milk", checked: true } })).toBe("- [x] milk");
  expect(markdownOf({ id: "b", held: true, kind: "block", typed: { kind: "block", text: "# Title" }, props: { text: "# Title" } })).toBe("# Title");
  expect(markdownOf({ id: "c", held: true, kind: "message", typed: { kind: "message", text: "# not a block", title: null, image: null, attachments: [], published: null, replyTo: null } })).toBe("# not a block");
});
