/**
 * Every action a person takes, refused by the core and with the node not answering, drawn in
 * happy-dom against the real API client (`public/api.ts`) over a stubbed `fetch`: the failure is
 * said beside the control that caused it, in plain words, and what the control shows is what the
 * node holds. And the server: every action endpoint answers a failure with a reason.
 */
import { afterEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import { render, type JSX } from "preact";
import { useEffect, useRef } from "preact/hooks";
import { act as settle } from "preact/test-utils";
import { EditorView } from "@codemirror/view";

const window = new Window({ url: "http://localhost/" });
// Bun has no DOM: every name the window has and the global scope lacks comes from happy-dom.
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;
// happy-dom has no popover API; where menus are placed isn't under test.
Object.assign(window.HTMLElement.prototype, { showPopover: () => undefined, hidePopover: () => undefined, togglePopover: () => undefined });

/**
 * The editor as a bare CodeMirror view. The real one adds interact's extensions, which under Bun
 * load a second @codemirror/state beside this one (the app's bundle has one); sending takes and puts
 * back the text through the view all the same.
 */
function BareEditor(props: { value: string; name?: string; onChange: (text: string) => void; onView?: (view: EditorView | null) => void; onBlur?: () => void }) {
  const parent = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const view = new EditorView({ doc: props.value, parent: parent.current ?? undefined, extensions: [EditorView.updateListener.of((u) => { if (u.docChanged) props.onChange(u.state.doc.toString()); })] });
    props.onView?.(view);
    return () => { view.destroy(); };
  }, []);
  return <div ref={parent} data-editor={props.name} onFocusOut={() => { props.onBlur?.(); }} />;
}
void mock.module("../public/text/editor.tsx", () => ({ Editor: BareEditor }));

const api = await import("../public/api.ts");
const { reactions, oneValue, decodeReactions } = await import("../public/space/modules/reactions.tsx");
const { composer, decodeComposer } = await import("../public/space/modules/composer.tsx");
const { thread, decodeThread } = await import("../public/space/modules/thread.tsx");
const { repost } = await import("../public/space/modules/repost.tsx");
const { profile } = await import("../public/space/modules/profile.tsx");
const { links } = await import("../public/space/modules/links.tsx");
const { tree, decodeTree } = await import("../public/space/modules/tree.tsx");
const { blocks } = await import("../public/space/modules/blocks.tsx");
const { Embed } = await import("../public/space/embed.tsx");
const { Parts } = await import("../public/style/parts.tsx");
const { setPref } = await import("../public/sites.tsx");
const { PRESETS } = await import("../src/composition.ts");
type Thing = import("../public/things.ts").Thing;

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** What the node does with every action: refuse it as the core does, or not answer at all. */
type Node = "refuses" | "down";
const REFUSED = "You aren't allowed to do that here: it takes write access, which you don't have.";
const FAILURES: Record<Node, string> = { refuses: REFUSED, down: api.NOT_ANSWERING };

function node(how: Node): { acted: unknown[] } {
  const acted: unknown[] = [];
  globalThis.fetch = ((input: string, init?: { body?: string }) => {
    if (input.startsWith("/api/act")) acted.push(JSON.parse(init?.body ?? "null"));
    if (how === "down") return Promise.reject(new TypeError("Failed to fetch"));
    return Promise.resolve(Response.json({ ok: false, reason: "needs write" }));
  }) as unknown as typeof fetch;
  return { acted };
}

const w = api.world({ device: "phone", as: "me" });
const editor = { provide: () => () => undefined, keysOf: () => undefined };
const space: Thing = { id: "space", held: true, typed: { kind: "place", place: "server", name: "S", topic: "", columns: [], look: { style: "", composition: null } } };
const post: Thing = { id: "post", held: true, kind: "message", typed: { kind: "message", text: "hello", title: null, image: null, published: null } };

async function draw(node: JSX.Element): Promise<HTMLElement> {
  const host = document.createElement("div");
  document.body.append(host);
  await settle(() => { render(node, host); });
  return host;
}

async function answered(): Promise<void> {
  for (let i = 0; i < 5; i++) await settle(() => new Promise((r) => setTimeout(r, 0)));
}

function click(el: Element | null): void {
  if (el === null) throw new Error("nothing to click");
  el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }) as unknown as Event);
}

/** The failure said inside `within`, which must be the control's own part of the page. */
const said = (within: Element | null) => within?.querySelector("[data-failed]")?.textContent ?? null;

async function type(host: HTMLElement, text: string): Promise<void> {
  const content = host.querySelector(".cm-content");
  const view = content === null ? null : EditorView.findFromDOM(content as HTMLElement);
  if (view === null) throw new Error("no editor");
  view.dispatch({ changes: { from: 0, insert: text } });
  await settle(() => undefined);
}

async function submit(host: HTMLElement): Promise<void> {
  const form = host.querySelector("form");
  if (form === null) throw new Error("no form");
  await settle(() => { form.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }) as unknown as Event); });
}

const editorText = (host: HTMLElement) => host.querySelector(".cm-content")?.textContent ?? "";

for (const how of ["refuses", "down"] as const) {
  const reason = FAILURES[how];

  test(`a reaction, by its button and by the like key, when the node ${how}`, async () => {
    const sent = node(how);
    const o = decodeReactions({ prop: "like", values: ["♥"] });
    const made = reactions(o, { act: w.act });
    const host = await draw(<>{made.item[0]?.draw(post)}</>);
    click(host.querySelector(".reaction"));
    await answered();
    expect(said(host.querySelector(".reactions"))).toBe(reason);
    expect(host.querySelector(".reaction")?.getAttribute("aria-pressed")).toBe("false");
    oneValue(o, { act: w.act })?.toggle(post);
    await answered();
    expect(sent.acted.length).toBe(2);
    expect(said(host.querySelector(".reactions"))).toBe(reason);
    render(null, host);
  });

  test(`a post, put back in the field with why, when the node ${how}`, async () => {
    node(how);
    const made = composer(decodeComposer({}), { act: w.act, provide: () => () => undefined, editor, space: () => space, into: () => "space", posts: () => null, focused: () => false, keyed: false });
    const host = await draw(<>{made.space[0]?.draw()}</>);
    await type(host, "a post");
    await submit(host);
    await answered();
    expect(said(host)).toBe(reason);
    expect(editorText(host)).toBe("a post");
    render(null, host);
  });

  test(`a reply when the node ${how}`, async () => {
    node(how);
    const made = thread(decodeThread({ show: "nested", depth: 2 }), {
      changes: () => () => undefined,
      thing: () => Promise.resolve(post),
      act: w.act,
      provide: () => () => undefined,
      editor,
      space: () => space,
      focus: () => "post",
      panel: { get: () => null, set: () => undefined },
      linkTo: (id) => `#${id}`,
      drawItem: () => <span />,
      enter: "newline",
      replyOrder: "oldest",
    });
    const host = await draw(<>{made.item[0]?.draw(post, 0)}</>);
    await type(host, "a reply");
    await submit(host);
    await answered();
    expect(said(host.querySelector(".replies"))).toBe(reason);
    expect(editorText(host)).toBe("a reply");
    render(null, host);
  });

  test(`a repost and a quote when the node ${how}`, async () => {
    node(how);
    const made = repost({ quote: true }, { changes: () => () => undefined, thing: () => Promise.resolve(post), act: w.act, editor, posts: () => "mine", drawItem: () => <span /> });
    const host = await draw(<>{made.item[0]?.draw(post, 0)}</>);
    click(host.querySelector(".repost-open"));
    await settle(() => undefined);
    click([...host.querySelectorAll(".repost-menu button")].find((b) => b.textContent === "Repost") ?? null);
    await answered();
    expect(said(host.querySelector(".repost"))).toBe(reason);
    click(host.querySelector(".repost-open"));
    await settle(() => undefined);
    await settle(() => { click([...host.querySelectorAll(".repost-menu button")].find((b) => b.textContent === "Quote") ?? null); });
    await type(host, "my comment");
    await submit(host);
    await answered();
    expect(said(host.querySelector(".repost"))).toBe(reason);
    expect(editorText(host)).toBe("my comment");
    render(null, host);
  });

  test(`a follow when the node ${how}`, async () => {
    node(how);
    const being: Thing = { id: "wren", held: true, typed: { kind: "being", name: "wren", handle: null, bio: "", posts: "wren-posts", follows: null, stories: null, notes: null, gallery: null, prefs: null, look: { style: "", composition: null } } };
    const follows: Thing = { id: "my-follows", held: true, relations: [] };
    const made = profile(null, { changes: () => () => undefined, thing: () => Promise.resolve(follows), act: w.act, me: () => "me", space: () => being, follows: () => "my-follows" });
    const host = await draw(<>{made.space[0]?.draw()}</>);
    await answered();
    click(host.querySelector(".profile-follow"));
    await answered();
    expect(said(host.querySelector(".profile"))).toBe(reason);
    expect(host.querySelector(".profile-follow")?.getAttribute("aria-pressed")).toBe("false");
    render(null, host);
  });

  test(`a game move, joining a game and adding to a list when the node ${how}`, async () => {
    node(how);
    const game: Thing = { id: "game", held: true, typed: { kind: "game", board: [null, null, null, null, null, null, null, null, null], turn: "x", x: "me", o: "them", winner: null } };
    const host = await draw(<Embed n={{ act: w.act, me: () => "me" }} t={game} />);
    click(host.querySelector(".cell"));
    await answered();
    expect(said(host.querySelector('[data-embed="game"]'))).toBe(reason);
    render(null, host);

    const open: Thing = { ...game, typed: { kind: "game", board: [null, null, null, null, null, null, null, null, null], turn: "x", x: null, o: null, winner: null } };
    const joining = await draw(<Embed n={{ act: w.act, me: () => "me" }} t={open} />);
    click(joining.querySelector(".embed-actions button"));
    await answered();
    expect(said(joining.querySelector('[data-embed="game"]'))).toBe(reason);
    render(null, joining);

    const list: Thing = { id: "list", held: true, typed: { kind: "list", name: "Songs", entries: [] } };
    const listHost = await draw(<Embed n={{ act: w.act, me: () => "me" }} t={list} />);
    const input = listHost.querySelector("input");
    if (input === null) throw new Error("no field");
    input.value = "a song";
    await settle(() => { input.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event); });
    await submit(listHost);
    await answered();
    expect(said(listHost.querySelector('[data-embed="list"]'))).toBe(reason);
    expect(input.value).toBe("a song");
    render(null, listHost);
  });

  test(`editing a page, its blocks, links and the tree when the node ${how}`, async () => {
    node(how);
    const block: Thing = { id: "b1", held: true, typed: { kind: "block", text: "saved" } };
    const page: Thing = { id: "page", held: true, typed: { kind: "page", title: "Saved title", body: "", day: null }, contains: [block] };
    const made = blocks(null, { act: w.act, editor, go: () => undefined, space: () => space, shown: () => page, linkTo: (id) => `#${id}` });
    const host = await draw(<>{made.space[0]?.draw()}</>);
    const title = host.querySelector<HTMLInputElement>(".page-title");
    if (title === null) throw new Error("no title");
    title.value = "New title";
    await settle(() => { title.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event); });
    await answered();
    expect(said(host.querySelector(".page"))).toBe(reason);
    expect(title.value).toBe("Saved title");
    click([...host.querySelectorAll(".page-actions button")].find((b) => b.textContent.includes("Sub-page")) ?? null);
    await answered();
    expect(said(host.querySelector(".page"))).toBe(reason);
    const field = host.querySelector<HTMLElement>(".block");
    if (field === null) throw new Error("no block");
    await type(field, "more ");
    await settle(() => { host.querySelector(".block .cm-content")?.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }) as unknown as Event); });
    await answered();
    expect(said(host.querySelector(".block"))).toBe(reason);
    render(null, host);

    const linksMade = links({ rel: "links" }, { changes: () => () => undefined, backlinks: () => Promise.resolve([]), held: () => Promise.resolve([page, { ...page, id: "other", typed: { kind: "page", title: "Other", body: "", day: null } }]), act: w.act, shown: () => page, linkTo: (id) => `#${id}` });
    const linksHost = await draw(<>{linksMade.space[0]?.draw()}</>);
    await answered();
    const select = linksHost.querySelector("select");
    if (select === null) throw new Error("no link picker");
    select.value = "other";
    await settle(() => { select.dispatchEvent(new window.Event("change", { bubbles: true }) as unknown as Event); });
    await answered();
    expect(said(linksHost.querySelector(".links-out"))).toBe(reason);
    render(null, linksHost);

    const treeMade = tree(decodeTree({}), { changes: () => () => undefined, thing: () => Promise.resolve(page), held: () => Promise.resolve([]), act: w.act, go: () => undefined, space: () => space, shown: () => null, linkTo: (id) => `#${id}`, linkToSpace: (id) => `#${id}` });
    const treeHost = await draw(<>{treeMade.space[0]?.draw()}</>);
    click(treeHost.querySelector(".tree-new"));
    await answered();
    expect(said(treeHost.querySelector(".tree"))).toBe(reason);
    render(null, treeHost);
  });

  test(`a parts change and making it everyone's when the node ${how}`, async () => {
    node(how);
    const base = PRESETS.timeline;
    const s = { device: "phone", as: "me" };
    const patch = { remove: ["reactions"], add: [] };
    const host = await draw(
      <Parts names={["feed", "reactions", "sort"]} base={base} composition={base} patch={patch} canShare onPatch={(p) => setPref(s, "prefs", "patches", p === null ? {} : { space: { remove: p.remove, add: [] } })} onShare={() => w.act({ do: "set", scope: "space", prop: "composition", value: null })} onClose={() => undefined} />,
    );
    const box = host.querySelector<HTMLInputElement>('[data-module-toggle="sort"]');
    if (box === null) throw new Error("no toggle");
    box.checked = true;
    await settle(() => { box.dispatchEvent(new window.Event("change", { bubbles: true }) as unknown as Event); });
    await answered();
    expect(said(host.querySelector(".parts"))).toBe(reason);
    expect(box.checked).toBe(false);
    click(host.querySelector("[data-share]"));
    await answered();
    expect(said(host.querySelector(".parts"))).toBe(reason);
    render(null, host);
  });

  test(`a theme or owner-style preference answers why it wasn't saved when the node ${how}`, async () => {
    node(how);
    expect(await setPref({ device: "phone", as: "me" }, null, "theme", "body {}")).toEqual({ ok: false, reason });
    expect(await setPref({ device: "phone", as: "me" }, "prefs", "plain", ["murmur.social"])).toEqual({ ok: false, reason });
  });
}

test("the node's other answers are read as reasons, never thrown", async () => {
  globalThis.fetch = (() => Promise.resolve(new Response("<html>bad gateway</html>", { status: 502, statusText: "Bad Gateway" }))) as unknown as typeof fetch;
  expect(await w.act({ do: "fetch", scope: "x" })).toEqual({ ok: false, reason: "The node answered 502 Bad Gateway instead of what was asked." });
  globalThis.fetch = (() => Promise.resolve(Response.json({ ok: false, reason: "not your turn" }))) as unknown as typeof fetch;
  expect(await w.act({ do: "fetch", scope: "x" })).toEqual({ ok: false, reason: "Not your turn." });
  globalThis.fetch = (() => Promise.resolve(Response.json({ error: "missing scope" }, { status: 400 }))) as unknown as typeof fetch;
  expect(await w.act({ do: "fetch", scope: "x" })).toEqual({ ok: false, reason: "Missing scope." });
  globalThis.fetch = (() => Promise.reject(new TypeError("Failed to fetch"))) as unknown as typeof fetch;
  expect(await api.inviteTo({ device: "phone", as: "me" }, "space")).toEqual({ ok: false, reason: api.NOT_ANSWERING });
});

test("only the answer to the latest attempt is said", async () => {
  const { attempt, useFailure, Failed } = await import("../public/failure.tsx");
  let give: (v: { ok: false; reason: string }) => void = () => undefined;
  const first = new Promise<{ ok: false; reason: string }>((r) => { give = r; });
  function Show() {
    const f = useFailure("k");
    return <Failed reason={f.failed} />;
  }
  const host = await draw(<Show />);
  const older = attempt("k", first);
  await settle(async () => { await attempt("k", Promise.resolve({ ok: true as const })); });
  give({ ok: false, reason: "old" });
  await settle(async () => { await older; });
  expect(said(host)).toBe(null);
  render(null, host);
});
