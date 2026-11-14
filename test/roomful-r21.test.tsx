/**
 * Round 21's Roomful parts against fakes of the shapes they declare: a place pictured by one rule
 * wherever places are listed; the header marking a channel as its list does; Create Channel offering
 * the types the space allows and making each from its parts (a forum's own composition, an
 * announcement's followers container with the server's picture), private or not; the space menu and
 * a channel list opening it; who may see a channel's followers; the day divider and the NEW line
 * placed in one row of the item tree.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;
const DomEvent = from.Event as typeof Event;

const { render } = await import("solid-js/web");
const { createSignal } = await import("solid-js");
const { placePicture } = await import("../public/space/people.ts");
const { title, decodeTitle } = await import("../public/space/modules/title.tsx");
const { channels, channelIcon, decodeChannels } = await import("../public/space/modules/channels.tsx");
const { spaceMenu } = await import("../public/space/modules/space-menu.tsx");
const { createChannel, decodeCreateChannel, typesOf, nameFor } = await import("../public/space/modules/create-channel.tsx");
const { among, recordReaders, decodeFollow } = await import("../public/space/modules/follow.tsx");
const { dayDivider } = await import("../public/space/modules/day-divider.tsx");
const { PRESETS, regionNamed, isRegion } = await import("../src/composition.ts");
type Thing = import("../src/views.ts").Thing;
type Action = import("../src/actions.ts").Action;

const settled = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
const icon = (meaning: string) => {
  const i = document.createElement("i");
  i.dataset.icon = meaning;
  return i;
};
const draw = (node: () => import("solid-js").JSX.Element): HTMLElement => {
  const host = document.createElement("div");
  document.body.append(host);
  render(node, host);
  return host;
};
const place = (id: string, kind: string, name: string, extra: Partial<Thing> = {}, typed: Record<string, unknown> = {}): Thing => ({ id, held: true, kind, name, typed: { kind: "place", place: kind, name, topic: "", columns: [], look: { composition: null, style: "" }, ...typed }, ...extra });
const role = (principal: string, roles: string[]) => ({ principal: { id: principal, name: principal }, roles });
const pic = { scope: "s", prop: "icon", blob: "b1", type: "image/svg+xml" };

test("a place is pictured by its own picture, else a one-to-one conversation by the other person's, else by none", () => {
  const n = { picture: (p: { blob: string }) => `/blob/${p.blob}`, avatarOf: (who: { id: string }) => `/avatar/${who.id}` };
  expect(placePicture(place("s", "place.server", "pond", {}, { icon: pic }), "me", n)).toBe("/blob/b1");
  expect(placePicture(place("c", "place.channel", "general"), "me", n)).toBeNull();
  const dm = place("dm", "place.chat", "", { roles: [role("me", ["read"]), role("tomek", ["read"])] });
  expect(placePicture(dm, "me", n)).toBe("/avatar/tomek");
  const group = place("g", "place.chat", "", { roles: [role("me", ["read"]), role("tomek", ["read"]), role("dae", ["read"])] });
  expect(placePicture(group, "me", n)).toBeNull();
  expect(placePicture({ ...group, typed: { kind: "place", place: "place.chat", name: "", topic: "", columns: [], look: { composition: null, style: "" }, icon: pic } }, "me", n)).toBe("/blob/b1");
});

test("the header marks a channel as the channel list does: an announcement channel by its megaphone, a forum by its own icon", () => {
  const o = decodeChannels({ followed: "announce", icons: [{ preset: "forum-channel", icon: "forum" }] });
  const news = place("n", "place.channel", "announcements", { props: { followers: "f" } });
  const forum = place("p", "place.channel", "pond-log", {}, { look: { composition: { preset: "forum-channel" }, style: "" } });
  expect(channelIcon(o, place("g", "place.channel", "general"))).toBe("hash");
  expect(channelIcon(o, news)).toBe("announce");
  expect(channelIcon(o, forum)).toBe("forum");
  expect(channelIcon(o, place("dm", "place.chat", ""))).toBeNull();
  const [shown, setShown] = createSignal<Thing | null>(news);
  const host = draw(() => title(decodeTitle({}), { shown, me: () => "me", act: () => Promise.resolve({ ok: true }), mark: (t) => channelIcon(o, t), icon }).draw());
  expect(host.querySelector<HTMLElement>(".title-mark")?.dataset.mark).toBe("announce");
  setShown(place("dm", "place.chat", "tomek"));
  expect(host.querySelector(".title-mark")).toBeNull();
});

const TYPES: import("../src/actions.ts").Json[] = [
  { label: "Text", description: "Send messages", icon: "hash" },
  { label: "Forum", description: "Organized discussions", icon: "forum", composition: "forum-channel" },
  { label: "Announcement", description: "Important updates", icon: "announce", writers: ["mod@{space}"], followers: { name: "{space} #{name}", readers: ["read@{channel}"], writers: ["*"] } },
];

test("the types offered are the space's own list where it carries one, else the composition's", () => {
  const o = decodeCreateChannel({ types: TYPES });
  expect(typesOf(o, place("s", "place.server", "pond")).map((t) => t.label)).toEqual(["Text", "Forum", "Announcement"]);
  expect(typesOf(o, place("s", "place.server", "pond", { props: { channelTypes: [{ label: "Text" }] } })).map((t) => t.label)).toEqual(["Text"]);
  expect(nameFor(o, "Frog Facts")).toBe("frog-facts");
  expect(nameFor(decodeCreateChannel({ slug: false }), "Frog Facts")).toBe("Frog Facts");
});

const makeDialog = (space: Thing) => {
  const acted: Action[] = [];
  const attached: [string, string][] = [];
  const went: string[] = [];
  let made = 0;
  const [opened, setOpened] = createSignal<{ list: string } | null>({ list: "Text channels" });
  const host = draw(() => createChannel(decodeCreateChannel({ types: TYPES }), {
    space: () => space,
    act: (a) => { acted.push(a); made++; return Promise.resolve({ ok: true, made: `made${String(made)}` }); },
    bytes: (s, prop) => Promise.resolve(s === space.id && prop === "icon" && space.typed?.kind === "place" && space.typed.icon !== undefined ? new Blob(["svg"], { type: "image/svg+xml" }) : null),
    attach: (s, prop) => { attached.push([s, prop]); return Promise.resolve({ ok: true }); },
    composition: (name) => (name === "forum-channel" ? { preset: "forum-channel" } : null),
    opened,
    close: () => setOpened(null),
    goTo: (id) => went.push(id),
    icon,
  }).draw());
  const name = (text: string) => {
    const input = host.querySelector<HTMLInputElement>(".create-channel-name input");
    if (input === null) throw new Error("no name field");
    input.value = text;
    input.dispatchEvent(new DomEvent("input", { bubbles: true }));
  };
  const choose = (label: string) => { [...host.querySelectorAll(".create-channel-type")].find((t) => t.textContent.includes(label))?.querySelector("input")?.dispatchEvent(new DomEvent("change", { bubbles: true })); };
  const submit = () => host.querySelector<HTMLFormElement>(".create-channel")?.dispatchEvent(new DomEvent("submit", { bubbles: true, cancelable: true }));
  return { host, acted, attached, went, name, choose, submit, opened };
};

test("Create Channel lists each type with its line, names the channel as Discord writes it, and makes a text channel read by the space", async () => {
  const d = makeDialog(place("srv", "place.server", "pond"));
  expect([...d.host.querySelectorAll(".create-channel-type-label")].map((e) => e.textContent)).toEqual(["Text", "Forum", "Announcement"]);
  expect(d.host.querySelector(".create-channel-within")?.textContent).toBe("in Text channels");
  expect(d.host.querySelector<HTMLButtonElement>(".create-channel-submit")?.disabled).toBe(true);
  d.name("Frog Facts");
  expect(d.host.querySelector<HTMLInputElement>(".create-channel-name input")?.value).toBe("frog-facts");
  d.submit();
  await settled();
  expect(d.acted).toEqual([{ do: "make", kind: "place.channel", in: "srv", props: { topic: "", name: "frog-facts" }, relations: [], readers: ["read@srv"], writers: ["write@srv"], admins: ["mod@srv"], until: null }]);
  expect(d.went).toEqual(["made1"]);
  expect(d.opened()).toBeNull();
});

test("a forum channel carries its own composition; a private one is read by the private readers alone", async () => {
  const d = makeDialog(place("srv", "place.server", "pond"));
  d.choose("Forum");
  d.name("pond-log");
  const sw = d.host.querySelector<HTMLInputElement>(".create-channel-private input");
  if (sw !== null) { sw.checked = true; sw.dispatchEvent(new DomEvent("change", { bubbles: true })); }
  d.submit();
  await settled();
  expect(d.acted[0]).toMatchObject({ kind: "place.channel", props: { name: "pond-log", composition: { preset: "forum-channel" } }, readers: ["mod@srv"] });
});

test("an announcement channel names a followers container anyone may add to, with the server's picture attached there", async () => {
  const d = makeDialog(place("srv", "place.server", "pond people", {}, { icon: pic }));
  d.choose("Announcement");
  d.name("news");
  d.submit();
  await settled();
  expect(d.acted).toEqual([
    { do: "make", kind: "place.channel", in: "srv", props: { topic: "", name: "news" }, relations: [], readers: ["read@srv"], writers: ["mod@srv"], admins: ["mod@srv"], until: null },
    { do: "make", kind: "followers", in: null, props: { name: "pond people #news" }, relations: [], readers: ["read@made1"], writers: ["*"], admins: [], until: null },
    { do: "set", scope: "made1", prop: "followers", value: "made2" },
  ]);
  expect(d.attached).toEqual([["made2", "icon"]]);
  expect(d.went).toEqual(["made1"]);
});

test("the space menu and the channel list's + open Create Channel where the space offers it", () => {
  const opened: string[] = [];
  const space = place("srv", "place.server", "pond", { contains: [place("g", "place.channel", "general")] });
  const menu = draw(() => spaceMenu({}, { space: () => space, owns: () => false, settings: () => undefined, invite: () => null, removePeople: () => null, profile: () => null, createChannel: () => () => opened.push(""), icon }).draw());
  menu.querySelector<HTMLButtonElement>(".space-menu-open")?.click();
  menu.querySelector<HTMLButtonElement>('[data-menu="create-channel"]')?.click();
  const list = draw(() => channels(decodeChannels({ label: "Text channels" }), { changes: () => () => undefined, held: () => Promise.resolve([]), act: () => Promise.resolve({ ok: true }), me: () => "me", provide: () => () => undefined, go: () => undefined, space: () => space, shown: () => "g", linkTo: (id) => `/${id}`, icon, under: null, avatarOf: () => null, pictureOf: () => null, add: (l) => opened.push(l), hidden: () => new Set(), unreads: null }).draw());
  list.querySelector<HTMLButtonElement>(".channels-add")?.click();
  expect(opened).toEqual(["", "Text channels"]);
  const none = draw(() => spaceMenu({}, { space: () => space, owns: () => false, settings: () => undefined, invite: () => null, removePeople: () => null, profile: () => null, createChannel: () => null, icon }).draw());
  none.querySelector<HTMLButtonElement>(".space-menu-open")?.click();
  expect(none.querySelector('[data-menu="create-channel"]')).toBeNull();
});

test("who may see a channel's followers: its managers (directly or through a server role) and its posters, as the composition names", () => {
  const o = decodeFollow({ readers: ["admin@{source}"] });
  expect(recordReaders(o, "news")).toEqual(["admin@news", "broadcast@news"]);
  expect(recordReaders(decodeFollow({}), "news")).toEqual(["read@news", "broadcast@news"]);
  const server = place("srv", "place.server", "pond", { roles: [role("dae", ["mod", "read"]), role("tomek", ["read"])] });
  const news = place("news", "place.channel", "announcements", { roles: [role("priya", ["admin"]), role("mod@srv", ["admin"]), role("bot", ["broadcast"]), role("read@srv", ["read"])] });
  const readers = recordReaders(o, "news");
  expect(among("priya", readers, news, server)).toBe(true);
  expect(among("dae", readers, news, server)).toBe(true);
  expect(among("bot", readers, news, server)).toBe(true);
  expect(among("tomek", readers, news, server)).toBe(false);
  expect(among("tomek", recordReaders(decodeFollow({}), "news"), news, server)).toBe(true);
});

test("the day divider and the NEW line are parts of one row of a chat message, each drawn by its own module", () => {
  const item = PRESETS.server.item;
  const row = regionNamed(item, "divider");
  expect(row?.dir).toBe("row");
  expect(row?.children.filter((c) => !isRegion(c)).map((c) => (isRegion(c) ? "" : c.module))).toEqual(["day-divider", "unreads"]);
  expect(regionNamed(item, "unread")).toBeNull();
  const message: Thing = { id: "m", held: true, kind: "message", at: Date.UTC(2026, 10, 13, 12), typed: { kind: "message", text: "hi", title: null, image: null, attachments: [], published: null, replyTo: null } };
  const host = draw(() => (
    <div class="item-divider" data-dir="row">
      {dayDivider().item(message, 0)}
      <div class="unread-line" role="separator" aria-label="New" />
    </div>
  ));
  expect(host.querySelector(".item-divider > .day-divider + .unread-line")).not.toBeNull();
});
