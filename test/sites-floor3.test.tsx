/**
 * Round 20's site defects, at the floor: a region of tabs showing one child region at a time; item
 * regions drawn only in the item states they name (the opened item); the community header's parts
 * placed apart; flair in its colours, as places, posts and profiles store it; a byline and a profile
 * naming a person by their bare handle; a reply count that opens its post over the page; notices by
 * age with Follow back and pictures; a nav entry that opens a panel; owner stylesheets per page.
 */
import { expect, test } from "bun:test";
import { Window } from "happy-dom";

const window = new Window({ url: "http://localhost/" });
const scope = globalThis as unknown as Record<string, unknown>;
const from = window as unknown as Record<string, unknown>;
for (const name of Object.getOwnPropertyNames(window)) if (!(name in scope)) scope[name] = from[name];
scope.window = window;

const { render } = await import("solid-js/web");
const { createSignal } = await import("solid-js");
const { decodeComposition, encodeComposition, PRESETS, regionNamed, isRegion } = await import("../src/composition.ts");
const { Regions, ItemView } = await import("../public/space/space.tsx");
const { communityHeader, decodeCommunityHeader } = await import("../public/space/modules/community-header.tsx");
const { labels, decodeLabels } = await import("../public/space/modules/labels.tsx");
const { byline, decodeByline } = await import("../public/space/modules/byline.tsx");
const { thread, decodeThread } = await import("../public/space/modules/thread.tsx");
const { notifications, decodeNotifications, sectioned } = await import("../public/space/modules/notifications.tsx");
const { siteNav, decodeSiteNav } = await import("../public/space/modules/site-nav.tsx");
const { decode, flairValue, labelsValue, profileFields, sheetAttachments, sheetOf, stylePropOf } = await import("../src/kinds.ts");
type Thing = import("../src/views.ts").Thing;
type Action = import("../src/actions.ts").Action;
type Json = import("../src/actions.ts").Json;
type Entry = import("../src/composition.ts").Entry;
type Made = import("../public/space/space.tsx").Made;
type Notice = import("../src/notifications.ts").Notice;

const settled = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
const icon = (meaning: string, label?: string) => {
  const i = document.createElement("i");
  i.dataset.icon = meaning;
  if (label !== undefined) i.setAttribute("aria-label", label);
  return i;
};
const none = () => () => undefined;
const draw = (node: () => import("solid-js").JSX.Element): HTMLElement => {
  const host = document.createElement("div");
  document.body.append(host);
  render(node, host);
  return host;
};
const message = (id: string, extra: Partial<Thing> = {}): Thing => ({ id, held: true, kind: "message", owner: { id: "dae", name: "dae", handle: "daedraws365" }, typed: { kind: "message", text: "", title: null, image: null, attachments: [], published: null, replyTo: null }, ...extra });
const cell = (v?: Json) => {
  const [get, set] = createSignal<Json | undefined>(v);
  return { get, set: (x: Json) => { set(() => x); return Promise.resolve({ ok: true as const }); } };
};

test("a region's label and the item states it's drawn in are kept through storing; a `when` that isn't states is a problem", () => {
  const stored = { preset: "p", layout: { region: "space", dir: "tabs", children: [{ region: "a", dir: "column", label: "For You", children: [] }] }, item: { region: "item", dir: "column", children: [{ region: "follow", dir: "row", when: { focused: true }, children: [] }] } };
  const d = decodeComposition(stored);
  expect(d?.problems).toEqual([]);
  expect(d?.value.layout.dir).toBe("tabs");
  expect(encodeComposition(d?.value ?? PRESETS.timeline)).toEqual(stored);
  const bad = decodeComposition({ ...stored, item: { region: "item", dir: "column", children: [{ region: "x", dir: "row", when: { focused: "yes" }, children: [] }] } });
  expect(bad?.problems.join()).toContain("when must map item states");
});

test("a tabs region shows one child region at a time under a tab for each, and arrows move between them", async () => {
  const a: Entry = { module: "a", options: {} };
  const b: Entry = { module: "b", options: {} };
  const always: Entry = { module: "c", options: {} };
  const made = new Map<Entry, Made>([[a, { draw: () => <p data-made="a" /> }], [b, { draw: () => <p data-made="b" /> }], [always, { draw: () => <p data-made="c" /> }]]);
  const layout: import("../src/composition.ts").Region = { region: "space", dir: "tabs", size: null, toggle: null, children: [{ region: "one", dir: "column" as const, size: null, toggle: null, label: "For You", children: [a] }, { region: "two", dir: "column" as const, size: null, toggle: null, children: [b] }, always] };
  const host = draw(() => <Regions layout={layout} made={made} shown={() => true} flags={{}} preset="p" names={[]} kind={undefined} />);
  const tabs = [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  expect(tabs.map((t) => t.textContent)).toEqual(["For You", "two"]);
  const panel = (name: string) => host.querySelector(`[data-region="${name}"]`);
  expect(panel("one")?.getAttribute("data-shown")).toBe("true");
  expect(panel("two")?.getAttribute("data-shown")).toBe("false");
  expect(panel("two")?.getAttribute("role")).toBe("tabpanel");
  expect(panel("two")?.getAttribute("aria-labelledby")).toBe(tabs[1]?.id);
  expect(host.querySelector('[data-made="c"]')).not.toBeNull();
  tabs[1]?.click();
  await settled();
  expect(panel("one")?.getAttribute("data-shown")).toBe("false");
  expect(panel("two")?.getAttribute("data-shown")).toBe("true");
  expect(tabs[1]?.getAttribute("aria-selected")).toBe("true");
  host.querySelector(".tabs")?.dispatchEvent(new (from.KeyboardEvent as typeof KeyboardEvent)("keydown", { key: "ArrowRight", bubbles: true }));
  await settled();
  expect(panel("one")?.getAttribute("data-shown")).toBe("true");
});

test("an item region with `when` is drawn only in those states: Threadhouse's Follow post on the opened post alone", () => {
  const follow: Entry = { module: "notify-settings", options: {} };
  const made = new Map<Entry, Made>([[follow, { item: () => <button class="follow-post" /> }]]);
  const root: import("../src/composition.ts").Region = { region: "item", dir: "column", size: null, toggle: null, children: [{ region: "follow", dir: "row" as const, size: null, toggle: null, when: { focused: true }, children: [follow] }, { region: "mine", dir: "row" as const, size: null, toggle: null, when: { mine: true, focused: false }, children: [] }] };
  const tree = { root, made, overlays: [], me: "dae" };
  const listed = draw(() => <ItemView tree={tree} item={message("p")} depth={0} focused={false} via={null} />);
  expect(listed.querySelector(".follow-post")).toBeNull();
  expect(listed.querySelector('[data-region="mine"]')).not.toBeNull();
  const opened = draw(() => <ItemView tree={tree} item={message("p")} depth={0} focused={true} via={null} />);
  expect(opened.querySelector(".follow-post")).not.toBeNull();
  expect(opened.querySelector('[data-region="mine"]')).toBeNull();
  const forum = PRESETS.forum.item;
  const region = regionNamed(forum, "follow");
  expect(region?.when).toEqual({ focused: true });
  expect(region?.children.some((n) => !isRegion(n) && n.module === "notify-settings")).toBe(true);
});

test("the community header draws the parts it's given, so its actions share a row with a bell", () => {
  const space: Thing = { id: "c", held: true, kind: "community", typed: { kind: "place", place: "community", name: "frogposting", topic: "", columns: [], look: { composition: null, style: "" } } };
  const n = { space: () => space, me: () => "dae", act: () => Promise.resolve({ ok: true as const }), owns: () => true, settings: () => undefined, icon, picture: () => "" };
  const name = draw(() => communityHeader(decodeCommunityHeader({ parts: ["name"] }), n).draw());
  expect(name.querySelector(".community-name")?.textContent).toBe("t/frogposting");
  expect(name.querySelector(".community-banner, .community-join")).toBeNull();
  const actions = draw(() => communityHeader(decodeCommunityHeader({ parts: ["mod", "join"] }), n).draw());
  expect([...actions.querySelectorAll("button")].map((b) => b.className)).toEqual(["community-mod", "community-join"]);
  const row = regionNamed(PRESETS.forum.layout, "actions");
  expect(row?.children.map((c) => (isRegion(c) ? c.region : c.module))).toEqual(["community-header", "notify-settings", "community-header"]);
});

test("flair is stored as its text, or with colours as `#rrggbb`; anything else isn't read as a colour", () => {
  expect(flairValue("art")).toEqual({ text: "art", colours: null });
  expect(flairValue({ text: "art", background: "#ffe066", color: "#1a1a1a" })).toEqual({ text: "art", colours: { background: "#ffe066", color: "#1a1a1a" } });
  expect(flairValue({ text: "art", background: "red; x: url(y)", color: "#1a1a1a" })).toEqual({ text: "art", colours: null });
  expect(flairValue("")).toBeNull();
  expect(labelsValue(["PSA", { text: "art", background: "#ffe066", color: "#1a1a1a" }])).toEqual([{ text: "PSA", emoji: "", colours: null }, { text: "art", emoji: "", colours: { background: "#ffe066", color: "#1a1a1a" } }]);
  expect(profileFields({ flair: { text: "tree frog enthusiast", background: "#099268", color: "#ffffff" } })).toMatchObject({ flair: "tree frog enthusiast", flairColours: { background: "#099268", color: "#ffffff" } });
});

test("post flair (labels): the pill in its colours; choosing one keeps the colours it has; the list's editor sets a label's background and text", async () => {
  const spaceProps = { name: "c", flairs: [{ text: "art", background: "#ffe066", color: "#1a1a1a" }, "PSA"] };
  const space: Thing = { id: "c", held: true, typed: decode("community", spaceProps), props: spaceProps };
  const acts: Action[] = [];
  const n = { me: () => "dae", place: () => space, act: (a: Action) => { acts.push(a); return Promise.resolve({ ok: true as const }); }, isOpen: () => true, close: () => undefined, icon };
  const o = decodeLabels({ colours: ["#099268"] });
  const coloured = draw(() => labels(o, n).item(message("p", { typed: decode("message", { text: "", title: "t" }), props: { text: "", title: "t", flair: { text: "art", background: "#ffe066", color: "#1a1a1a" } } }), 0));
  const pill = coloured.querySelector<HTMLElement>(".label-pill");
  expect(pill?.hasAttribute("data-coloured")).toBe(true);
  expect(pill?.style.getPropertyValue("--flair-bg")).toBe("#ffe066");
  coloured.querySelector<HTMLButtonElement>(".labels-open")?.click();
  await settled();
  coloured.querySelector<HTMLButtonElement>('[role="menuitemradio"]')?.click();
  await settled();
  expect(acts.pop()).toEqual({ do: "set", scope: "p", prop: "flair", value: { text: "art", background: "#ffe066", color: "#1a1a1a" } });
  const settings = draw(() => labels(o, n).draw());
  await settled();
  const psa = settings.querySelector('.labels-row[data-label="PSA"]');
  psa?.querySelector<HTMLButtonElement>('.label-swatch[aria-label="#099268"]')?.click();
  await settled();
  expect(acts.pop()).toEqual({ do: "set", scope: "c", prop: "flairs", value: [{ text: "art", background: "#ffe066", color: "#1a1a1a" }, { text: "PSA", background: "#099268", color: "#ffffff" }] });
  settings.querySelector('.labels-row[data-label="art"]')?.querySelectorAll<HTMLButtonElement>(".label-ink button")[0]?.click();
  await settled();
  expect(acts.pop()).toEqual({ do: "set", scope: "c", prop: "flairs", value: [{ text: "art", background: "#ffe066", color: "#ffffff" }, "PSA"] });
});

test("a byline can name a person by their bare handle, and draws their flair in its colours", () => {
  const n = { linkTo: (id: string) => `/${id}`, person: () => undefined, nameOf: (w: { name: string }) => w.name, flairOf: () => ({ text: "tree frog enthusiast", colours: { background: "#099268", color: "#ffffff" } }), avatarOf: () => null };
  const bare = draw(() => byline(decodeByline({ name: "handle" }), n).item(message("p")));
  expect(bare.querySelector(".byline-name")?.textContent).toBe("daedraws365");
  const flair = bare.querySelector<HTMLElement>(".byline-flair");
  expect(flair?.style.getPropertyValue("--flair-ink")).toBe("#ffffff");
  const named = draw(() => byline(decodeByline({}), { ...n, flairOf: () => null }).item(message("p")));
  expect(named.querySelector(".byline-name")?.textContent).toBe("dae");
  expect(named.querySelector(".byline-flair")).toBeNull();
});

test("a reply count says what the options word, opens its item over the page where it's handed a way, and draws nothing with no icon and no replies", async () => {
  const opened: string[] = [];
  const base = { changes: none, thing: (id: string) => Promise.resolve(message(id)), act: () => Promise.resolve({ ok: true as const }), editor: { provide: none, keysOf: () => undefined }, space: () => message("s"), focus: () => null, panel: { get: () => null, set: () => undefined }, linkTo: (id: string) => `/p/${id}`, drawItem: () => <span />, enter: "submit" as const, replyOrder: "oldest" as const, icon };
  const o = decodeThread({ show: "count", icon: false, label: "View all {count} comments", one: "View 1 comment" });
  const many = draw(() => thread(o, { ...base, open: (id) => opened.push(id) }).item(message("p", { contains: [message("c1"), message("c2")] }), 0));
  expect(many.querySelector(".thread-count")?.textContent).toBe("View all 2 comments");
  many.querySelector<HTMLAnchorElement>(".thread-link")?.dispatchEvent(new (from.MouseEvent as typeof MouseEvent)("click", { bubbles: true, cancelable: true, button: 0 }));
  await settled();
  expect(opened).toEqual(["p"]);
  const one = draw(() => thread(o, base).item(message("p", { contains: [message("c1")] }), 0));
  expect(one.querySelector(".thread-count")?.textContent).toBe("View 1 comment");
  const zero = draw(() => thread(o, base).item(message("p"), 0));
  expect(zero.querySelector(".thread-link")).toBeNull();
  const iconOnly = draw(() => thread(decodeThread({ show: "count", label: "" }), base).item(message("p", { contains: [message("c1")] }), 0));
  expect(iconOnly.querySelector(".thread-count")?.textContent).toBe("");
  expect(iconOnly.querySelector('[data-icon="comment"]')).not.toBeNull();
});

test("notices go under headings by age, with Follow back for a follow and the picture of the post", async () => {
  const day = 86_400_000;
  const now = 100 * day;
  const at = (days: number, item: string, causes: string[], about: string | null = "post"): Notice => ({ item, by: "tomek", at: now - days * day, about, causes, places: ["gallery"] });
  const sections = [{ label: "This week", days: 7 }, { label: "This month", days: 30 }, { label: "Earlier", days: null }];
  const rows = [at(1, "a", ["born/message/mark/like"]), at(10, "b", ["rel/follows"]), at(40, "c", ["born/message/message"])].map((x) => ({ notices: [x] }));
  expect(sectioned(sections, rows, now).map((s) => [s.label, s.rows.length])).toEqual([["This week", 1], ["This month", 1], ["Earlier", 1]]);
  expect(sectioned([], rows, now)).toEqual([{ label: null, rows }]);
  const follows: string[] = [];
  const [following, setFollowing] = createSignal(false);
  const changed = new Set<() => void>();
  const o = decodeNotifications({ sections: [{ label: "This week", days: 7 }, { label: "Earlier" }], shown: [], follow: ["rel/follows"], pictures: true, tabs: [{ label: "All", causes: ["*"] }] });
  const answer = { notices: [{ ...at(0, "f", ["rel/follows"], null), at: Date.now() - 1000 }, { ...at(0, "l", ["born/message/mark/like"]), at: Date.now() - 2000 }], things: [] };
  const host = draw(() => notifications(o, {
    avatarOf: () => null,
    changes: (l) => { changed.add(l); return () => changed.delete(l); },
    notices: () => Promise.resolve(answer),
    thing: (id) => Promise.resolve(message(id, { typed: { kind: "message", text: "", title: null, image: { blob: "b", type: "image/png" }, attachments: [], published: null, replyTo: null } })),
    seen: cell(0),
    drawItem: () => <span />,
    linkTo: (id) => `/p/${id}`,
    icon,
    following: () => Promise.resolve(following()),
    follow: (being) => { follows.push(being); setFollowing(true); for (const l of changed) l(); return Promise.resolve({ ok: true as const }); },
    picture: (t) => `/blob/${t.id}`,
    lists: () => null,
  }).draw());
  await settled();
  expect(host.querySelector(".notifications-section-title")?.textContent).toBe("This week");
  expect(host.querySelector(".notifications-tabs")).toBeNull();
  expect(host.querySelector<HTMLImageElement>(".notification-picture")?.getAttribute("src")).toBe("/blob/post");
  const button = host.querySelector<HTMLButtonElement>(".notification-follow");
  expect(button?.textContent).toBe("Follow back");
  button?.click();
  await settled();
  expect(follows).toEqual(["tomek"]);
  expect(host.querySelector(".notification-follow")?.textContent).toBe("Following");
});

test("a nav entry with a panel flips the viewer's setting the panel's region follows, instead of leading to a page", async () => {
  const settings: Record<string, ReturnType<typeof cell>> = {};
  const setting = (key: string) => (settings[key] ??= cell());
  const host = draw(() => siteNav(decodeSiteNav({ items: ["home", "notifications"], panels: { notifications: "photoloop.notifications" } }), { linkTo: (name) => `/${name}`, current: () => "home", act: null, logo: () => null, badge: () => 0, icon, setting }).draw());
  const entry = host.querySelector<HTMLButtonElement>('button.site-nav-item[data-page="notifications"]');
  expect(entry?.getAttribute("aria-expanded")).toBe("false");
  expect(host.querySelector('a[data-page="notifications"]')).toBeNull();
  entry?.click();
  await settled();
  expect(settings["photoloop.notifications"]?.get()).toBe(true);
  expect(entry?.getAttribute("aria-expanded")).toBe("true");
  const panel = regionNamed(PRESETS.photos.layout, "notices");
  expect([panel?.toggle, panel?.hidden]).toEqual(["photoloop.notifications", true]);
});

test("an owner's stylesheets attach to what they style, a page, a site or the whole space, and cascade from the space to the page", () => {
  const props = {
    name: "dae",
    style: "legacy",
    [stylePropOf({ to: "space" })]: ".a {}",
    [stylePropOf({ to: "site", host: "quipline.social" })]: ".b {}",
    [stylePropOf({ to: "page", preset: "profile" })]: ".c {}",
    "style:photo-profile": ".d {}",
  };
  const being = decode("being", props);
  const look = being.kind === "being" ? being.look : null;
  if (look === null) throw new Error("not a being");
  // A profile on Quipline gets all three; Photoloop's profile only the space's and its own page's (kept as Round 20 did, `style:<preset>`).
  const drawn = (l: typeof look, host: string | null, preset: string) => sheetAttachments(host, preset).map((a) => sheetOf(l, a)).filter((c) => c !== "");
  expect(drawn(look, "quipline.social", "profile")).toEqual([".a {}", ".b {}", ".c {}"]);
  expect(drawn(look, "photoloop.pics", "photo-profile")).toEqual([".a {}", ".d {}"]);
  expect(sheetOf(look, { to: "page", preset: "timeline" })).toBe("");
  // Styling one never overwrites another: each is its own prop.
  expect(new Set([stylePropOf({ to: "space" }), stylePropOf({ to: "site", host: "x" }), stylePropOf({ to: "page", preset: "x" })]).size).toBe(3);
  // Off every site (no host), only the space's; and a sheet stored before Round 20 is drawn nowhere, since nothing said what it styles.
  expect(drawn(look, null, "none")).toEqual([".a {}"]);
  const plain = decode("being", { name: "dae", style: "legacy" });
  expect(plain.kind === "being" ? drawn(plain.look, "quipline.social", "profile") : null).toEqual([]);
});

test("Explore is X's tabs over what exists: trends, the most liked posts, posts sharing links, posts using a topic's word", () => {
  const tabs = regionNamed(PRESETS.explore.layout, "items");
  expect(tabs?.dir).toBe("tabs");
  expect(tabs?.children.map((c) => (isRegion(c) ? c.label : null))).toEqual(["For You", "Trending", "News", "Sports", "Entertainment"]);
  const photo = PRESETS.photos.item;
  expect(regionNamed(photo, "more")?.when).toEqual({ focused: false });
  expect(regionNamed(photo, "replies")?.when).toEqual({ focused: true });
});
