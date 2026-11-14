/**
 * Every action a person takes, refused by the core and with the node not answering, drawn in
 * happy-dom against the real API client (`public/api.ts`) over a stubbed `fetch`: the failure is
 * said beside the control that caused it, in plain words, and what the control shows is what the
 * node holds.
 */
import { afterEach, expect, mock, test } from "bun:test";
import { Window } from "happy-dom";
import type { JSX } from "solid-js";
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
  const { onCleanup, onMount } = solid;
  let parent!: HTMLDivElement;
  onMount(() => {
    const view = new EditorView({ doc: props.value, parent, extensions: [EditorView.updateListener.of((u) => { if (u.docChanged) props.onChange(u.state.doc.toString()); })] });
    props.onView?.(view);
    onCleanup(() => { view.destroy(); });
  });
  return <div ref={parent} data-editor={props.name} onFocusOut={() => { props.onBlur?.(); }} />;
}
const solid = await import("solid-js");
const { render } = await import("solid-js/web");
void mock.module("../public/text/editor.tsx", () => ({ Editor: BareEditor }));

const api = await import("../public/api.ts");
const { reactions, oneValue, decodeReactions } = await import("../public/space/modules/reactions.tsx");
const { composer, decodeComposer } = await import("../public/space/modules/composer.tsx");
const { thread, decodeThread } = await import("../public/space/modules/thread.tsx");
const { repost } = await import("../public/space/modules/repost.tsx");
const { profile, decodeProfile } = await import("../public/space/modules/profile.tsx");
const { whoToFollow, decodeWhoToFollow } = await import("../public/space/modules/who-to-follow.tsx");
const { FollowButton, decodeFollowing } = await import("../public/space/modules/following.tsx");
const { title, decodeTitle } = await import("../public/space/modules/title.tsx");
const { links } = await import("../public/space/modules/links.tsx");
const { tree, decodeTree } = await import("../public/space/modules/tree.tsx");
const { blocks } = await import("../public/space/modules/blocks.tsx");
const { spaceSettings, decodeSpaceSettings } = await import("../public/space/modules/space-settings.tsx");
const { createSpace, decodeCreateSpace } = await import("../public/space/modules/create-space.tsx");
const { userSettings, decodeUserSettings } = await import("../public/space/modules/user-settings.tsx");
const { toggle, decodeToggle } = await import("../public/space/modules/toggle.tsx");
const { moderation, decodeModeration } = await import("../public/space/modules/moderation.tsx");
const { Embed } = await import("../public/space/embed.tsx");
const { setPref } = await import("../public/sites.tsx");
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
const icon = (meaning: string) => <i data-icon={meaning} />;
const none = () => () => undefined;
const look = { style: "", composition: null };
const space: Thing = { id: "space", held: true, typed: { kind: "place", place: "server", name: "S", topic: "", columns: [], look } };
const post: Thing = { id: "post", held: true, kind: "message", typed: { kind: "message", text: "hello", title: null, image: null, attachments: [], published: null, replyTo: null } };
const being = (id: string, posts: string): Thing => ({ id, held: true, typed: { kind: "being", name: id, posts, follows: null, stories: null, notes: null, gallery: null, prefs: null, look } });

const drawn = new Map<Element, () => void>();

/** Draws `node` into a new element in the page, in a root of its own, until `undraw`. */
async function draw(node: () => JSX.Element): Promise<HTMLElement> {
  const host = document.createElement("div");
  document.body.append(host);
  drawn.set(host, render(node, host));
  await settle();
  return host;
}

function undraw(host: Element): void {
  drawn.get(host)?.();
  drawn.delete(host);
  host.remove();
}

/** Lets answers already given, and what they set off, land. */
async function settle(run?: () => unknown): Promise<void> {
  await run?.();
  await Promise.resolve();
}

async function answered(): Promise<void> {
  for (let i = 0; i < 5; i++) await settle(() => new Promise((r) => setTimeout(r, 0)));
}

async function click(el: Element | null | undefined): Promise<void> {
  if (el === null || el === undefined) throw new Error("nothing to click");
  await settle(() => { el.dispatchEvent(new window.MouseEvent("click", { bubbles: true }) as unknown as Event); });
}

async function fire(el: Element | null, type: "input" | "change", value?: string): Promise<void> {
  if (el === null) throw new Error(`nothing to ${type}`);
  if (value !== undefined) (el as HTMLInputElement).value = value;
  await settle(() => { el.dispatchEvent(new window.Event(type, { bubbles: true }) as unknown as Event); });
}

const button = (host: Element, text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent.includes(text));

/** The failure said inside `within`, which must be the control's own part of the page. */
const said = (within: Element | null) => within?.querySelector("[data-failed]")?.textContent ?? null;

async function type(host: HTMLElement, text: string): Promise<void> {
  const content = host.querySelector(".cm-content");
  const view = content === null ? null : EditorView.findFromDOM(content as HTMLElement);
  if (view === null) throw new Error("no editor");
  view.dispatch({ changes: { from: 0, insert: text } });
  await settle(() => undefined);
}

async function submit(host: Element): Promise<void> {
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
    const host = await draw(() => reactions(o, { act: w.act, who: null, icon, custom: () => [] }).item(post));
    await click(host.querySelector(".reaction"));
    await answered();
    expect(said(host.querySelector(".reactions"))).toBe(reason);
    expect(host.querySelector(".reaction")?.getAttribute("aria-pressed")).toBe("false");
    oneValue(o, { act: w.act })?.toggle(post);
    await answered();
    expect(sent.acted.length).toBe(2);
    expect(said(host.querySelector(".reactions"))).toBe(reason);
    undraw(host);
  });

  test(`a post, put back in the field with why, when the node ${how}`, async () => {
    node(how);
    const made = composer(decodeComposer({}), { act: w.act, provide: none, editor, space: () => space, into: () => "space", name: () => "S", own: () => null, probe: () => Promise.resolve({}), focused: () => false, keyed: false, replying: { get: () => null, set: () => undefined }, changes: none, thing: () => Promise.resolve(post), me: () => ({ id: "me", name: "me" }), isOpen: () => false, close: () => undefined, suggest: [], icon, upload: w.upload, parts: [], avatarOf: () => null, typing: null });
    const host = await draw(() => made.draw());
    await answered();
    await type(host, "a post");
    await submit(host);
    await answered();
    expect(said(host.querySelector(".composer-wrap"))).toBe(reason);
    expect(editorText(host)).toBe("a post");
    undraw(host);
  });

  test(`a reply when the node ${how}`, async () => {
    node(how);
    const made = thread(decodeThread({ show: "nested", depth: 2 }), { changes: none, thing: () => Promise.resolve(post), act: w.act, editor, space: () => space, focus: () => "post", panel: { get: () => null, set: () => undefined }, linkTo: (id) => `#${id}`, drawItem: () => <span />, enter: "newline", replyOrder: "oldest", icon });
    const host = await draw(() => made.item(post, 0));
    await answered();
    await type(host, "a reply");
    await submit(host);
    await answered();
    expect(said(host.querySelector(".replies"))).toBe(reason);
    expect(editorText(host)).toBe("a reply");
    undraw(host);
  });

  test(`a repost and a quote when the node ${how}`, async () => {
    node(how);
    const host = await draw(() => repost({ quote: true }, { act: w.act, editor, posts: () => "mine", icon }).item(post));
    await click(host.querySelector(".repost-open"));
    await click(button(host, "Repost"));
    await answered();
    expect(said(host.querySelector(".repost"))).toBe(reason);
    await click(host.querySelector(".repost-open"));
    await click(button(host, "Quote"));
    await answered();
    await type(host, "my comment");
    await submit(host);
    await answered();
    expect(said(host.querySelector(".repost"))).toBe(reason);
    expect(editorText(host)).toBe("my comment");
    undraw(host);
  });

  test(`following, from a profile and from who to follow, when the node ${how}`, async () => {
    node(how);
    const wren = being("wren", "wren-posts");
    const follows: Thing = { id: "my-follows", held: true, relations: [] };
    const o = decodeFollowing({});
    const n = { changes: none, thing: (id: string) => Promise.resolve(id === "my-follows" ? follows : wren), things: (joined: string) => Promise.resolve(joined.split(" ").map((id) => ({ id, held: true }))), backlinks: () => Promise.resolve([]), act: w.act, me: () => "me", mine: () => "my-follows", shown: () => null, placeOpen: () => false, find: () => Promise.resolve(null), message: () => Promise.resolve({ ok: true as const }), confirm: null, setting: () => ({ get: () => undefined, set: () => Promise.resolve({ ok: true as const }) }), person: () => null, avatarOf: () => null, icon };
    const button = (who: { id: string; name: string }) => <FollowButton o={o} n={n} who={who.id} name={who.name} />;
    const made = profile(decodeProfile({}), { me: () => "me", space: () => wren, shown: () => null, follow: button, counts: () => ({ following: () => 0, followers: () => 0 }), tab: { get: () => null, set: () => undefined }, edit: () => undefined, back: () => null, icon, avatarOf: () => null, picture: () => "" });
    const host = await draw(() => made.draw());
    await answered();
    await click(host.querySelector(".following-button"));
    await answered();
    expect(said(host.querySelector(".profile-head"))).toBe(reason);
    expect(host.querySelector(".following-button")?.getAttribute("data-state")).toBe("follow");
    undraw(host);

    const suggest = whoToFollow(decodeWhoToFollow({}), { changes: none, held: () => Promise.resolve([wren]), me: () => "me", followed: () => [], follow: button, person: () => null, avatarOf: () => null });
    const card = await draw(() => suggest.draw());
    await answered();
    await click(card.querySelector(".following-button"));
    await answered();
    expect(said(card.querySelector(".who-to-follow"))).toBe(reason);
    undraw(card);
  });

  test(`a game move, joining a game and adding to a list when the node ${how}`, async () => {
    node(how);
    const board: import("../src/kinds.ts").Board = [null, null, null, null, null, null, null, null, null];
    const game: Thing = { id: "game", held: true, typed: { kind: "game", board, turn: "x", x: "me", o: "them", winner: null } };
    const host = await draw(() => <Embed n={{ act: w.act, me: () => "me" }} t={game} />);
    await click(host.querySelector(".cell"));
    await answered();
    expect(said(host.querySelector('[data-embed="game"]'))).toBe(reason);
    undraw(host);

    const open: Thing = { ...game, typed: { kind: "game", board, turn: "x", x: null, o: null, winner: null } };
    const joining = await draw(() => <Embed n={{ act: w.act, me: () => "me" }} t={open} />);
    await click(joining.querySelector(".embed-actions button"));
    await answered();
    expect(said(joining.querySelector('[data-embed="game"]'))).toBe(reason);
    undraw(joining);

    const list: Thing = { id: "list", held: true, typed: { kind: "list", name: "Songs", entries: [] } };
    const listHost = await draw(() => <Embed n={{ act: w.act, me: () => "me" }} t={list} />);
    const input = listHost.querySelector("input");
    await fire(input, "input", "a song");
    await submit(listHost);
    await answered();
    expect(said(listHost.querySelector('[data-embed="list"]'))).toBe(reason);
    expect(input?.value).toBe("a song");
    undraw(listHost);
  });

  test(`editing a page, its blocks, links and the tree when the node ${how}`, async () => {
    node(how);
    const block: Thing = { id: "b1", held: true, typed: { kind: "block", text: "saved" } };
    const page: Thing = { id: "page", held: true, typed: { kind: "page", title: "Saved title", body: "", day: null, orderList: null }, contains: [block] };
    const host = await draw(() => blocks(null, { act: w.act, editor, go: () => undefined, space: () => space, shown: () => page, linkTo: (id) => `#${id}` }).draw());
    await answered();
    const titleField = host.querySelector<HTMLInputElement>(".page-title");
    await fire(titleField, "change", "New title");
    await answered();
    expect(said(host.querySelector(".page"))).toBe(reason);
    expect(titleField?.value).toBe("Saved title");
    await click(button(host, "Sub-page"));
    await answered();
    expect(said(host.querySelector(".page"))).toBe(reason);
    const field = host.querySelector<HTMLElement>(".block");
    if (field === null) throw new Error("no block");
    await type(field, "more ");
    await settle(() => { host.querySelector(".block .cm-content")?.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }) as unknown as Event); });
    await answered();
    expect(said(host.querySelector(".block"))).toBe(reason);
    undraw(host);

    const other: Thing = { ...page, id: "other", typed: { kind: "page", title: "Other", body: "", day: null, orderList: null } };
    const linksHost = await draw(() => links({ rel: "links" }, { changes: none, backlinks: () => Promise.resolve([]), held: () => Promise.resolve([page, other]), act: w.act, shown: () => page, linkTo: (id) => `#${id}` }).draw());
    await answered();
    await fire(linksHost.querySelector("select"), "change", "other");
    await answered();
    expect(said(linksHost.querySelector(".links-out"))).toBe(reason);
    undraw(linksHost);

    const treeHost = await draw(() => tree(decodeTree({}), { changes: none, thing: () => Promise.resolve(page), held: () => Promise.resolve([]), act: w.act, go: () => undefined, space: () => space, shown: () => null, linkTo: (id) => `#${id}`, linkToSpace: (id) => `#${id}` }).draw());
    await click(treeHost.querySelector(".tree-new"));
    await answered();
    expect(said(treeHost.querySelector(".tree"))).toBe(reason);
    undraw(treeHost);
  });

  test(`renaming a conversation when the node ${how}`, async () => {
    node(how);
    const chat: Thing = { ...space, typed: { kind: "place", place: "chat", name: "Old", topic: "", columns: [], look } };
    const host = await draw(() => title(decodeTitle({ rename: true }), { shown: () => chat, me: () => "me", act: w.act, mark: () => null, icon: () => document.createElement("i") }).draw());
    await click(host.querySelector("button.title-name"));
    const field = host.querySelector<HTMLInputElement>(".title-rename");
    if (field === null) throw new Error("no rename field");
    field.value = "New";
    await settle(() => { field.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }) as unknown as Event); });
    await answered();
    expect(said(host.querySelector(".title"))).toBe(reason);
    expect(host.querySelector(".title-name")?.textContent).toBe("Old");
    undraw(host);
  });

  test(`making a space and changing its settings and roles when the node ${how}`, async () => {
    node(how);
    const creating = await draw(() => createSpace(decodeCreateSpace({}), { act: w.act, myName: () => "me", goTo: () => undefined, icon }).draw());
    await click(creating.querySelector(".create-space"));
    await submit(creating);
    await answered();
    expect(said(creating.querySelector(".create-space-dialog"))).toBe(reason);
    expect(creating.querySelector(".create-space-dialog")).not.toBeNull();
    undraw(creating);

    const held: Thing = { ...space, roles: [{ principal: { id: "dae", name: "dae" }, roles: ["read"] }] };
    const settings = await draw(() => spaceSettings(decodeSpaceSettings({}), { space: () => held, act: w.act, isOpen: () => true, close: () => undefined, editLook: () => null, editLayout: () => null, more: () => [], sections: () => [], icon, picture: () => "", upload: w.upload }).draw());
    const name = settings.querySelector<HTMLInputElement>(".identity-field input");
    await fire(name, "change", "Renamed");
    await answered();
    expect(said(name?.closest(".identity-field") ?? null)).toBe(reason);
    expect(name?.value).toBe("S");
    await click(settings.querySelector('[data-section="roles"]'));
    const box = settings.querySelector<HTMLInputElement>(".roles-table input[type=checkbox]:not(:checked)");
    if (box === null) throw new Error("no role to grant");
    box.checked = true;
    await fire(box, "change");
    await answered();
    expect(said(settings.querySelector(".settings-content"))).toBe(reason);
    expect(box.checked).toBe(false);
    undraw(settings);
  });

  test(`a setting, the density and one's identity when the node ${how}`, async () => {
    node(how);
    const s = { device: "phone", as: "me" };
    const setting = { get: () => undefined, set: (v: import("../src/actions.ts").Json) => setPref(s, "prefs", "settings", { members: v }) };
    const toggled = await draw(() => toggle(decodeToggle({ setting: "members" }), { setting, icon }).draw());
    await click(toggled.querySelector(".toggle"));
    await answered();
    expect(said(toggled)).toBe(reason);
    expect(toggled.querySelector(".toggle")?.getAttribute("aria-pressed")).toBe("true");
    undraw(toggled);

    const me = being("me", "my-posts");
    const settings = await draw(() => userSettings(decodeUserSettings({}), { changes: none, more: () => [], thing: () => Promise.resolve(me), backlinks: () => Promise.resolve([]), findPerson: () => Promise.resolve(null), act: w.act, me: () => "me", isOpen: () => true, close: () => undefined, density: setting, icon, picture: () => "", upload: w.upload }).draw());
    await answered();
    const displayName = settings.querySelector<HTMLInputElement>('[data-field="name"] input');
    await fire(displayName, "change", "someone else");
    await answered();
    expect(said(settings.querySelector('[data-field="name"]'))).toBe(reason);
    expect(displayName?.value).toBe("me");
    await click(button(settings, "Appearance"));
    const compact = settings.querySelector<HTMLInputElement>('input[name="density"]:not(:checked)');
    if (compact === null) throw new Error("no density choice");
    compact.checked = true;
    await fire(compact, "change");
    await answered();
    expect(said(settings.querySelector(".settings-choice"))).toBe(reason);
    expect(compact.checked).toBe(false);
    undraw(settings);
  });

  test(`kicking and banning someone from a space when the node ${how}`, async () => {
    const sent = node(how);
    let asked = 0;
    const o = decodeModeration({ actions: [{ label: "Kick", does: ["revoke-membership"], ask: "{name} goes." }, { label: "Ban", does: ["revoke-membership", "deny"] }] });
    const host = await draw(() => moderation(o, { members: () => [{ id: "dae", name: "dae", roles: ["read", "write"] }], space: () => "space", act: w.act, rolesOf: () => Promise.resolve(["read", "write"]), confirm: () => { asked++; return Promise.resolve(asked > 1); }, name: () => "S", isOpen: () => true, close: () => undefined, icon }).draw());
    await click(button(host, "Kick"));
    await answered();
    expect(sent.acted).toEqual([]);
    await click(button(host, "Kick"));
    await answered();
    expect(sent.acted).toEqual([{ do: "revoke", scope: "space", principal: "dae", role: "write", deny: false }]);
    await answered();
    expect(said(host.querySelector('[data-member="dae"]'))).toBe(reason);
    expect(host.querySelector(".remove-people-note")).toBeNull();
    undraw(host);
  });

  test(`a theme or owner-style preference answers why it wasn't saved when the node ${how}`, async () => {
    node(how);
    expect(await setPref({ device: "phone", as: "me" }, null, "theme", "body {}")).toEqual({ ok: false, reason });
    expect(await setPref({ device: "phone", as: "me" }, "prefs", "plain", ["quipline.social"])).toEqual({ ok: false, reason });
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
    return <Failed reason={f.failed()} />;
  }
  const host = await draw(() => <Show />);
  const older = attempt("k", first);
  await settle(async () => { await attempt("k", Promise.resolve({ ok: true as const })); });
  give({ ok: false, reason: "old" });
  await settle(async () => { await older; });
  expect(said(host)).toBe(null);
  undraw(host);
});
