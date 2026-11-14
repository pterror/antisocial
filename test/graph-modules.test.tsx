/**
 * Following as one capability, drawn against fakes of the shapes it declares: the button's Follow,
 * Follow back, Following and Requested from one relation, and what each press does; counts that leave
 * out a private account's requests; the request list's Confirm and Delete; going private and public;
 * suggestions from the same relation; a feed handed its source as a value; and notices with the
 * requests above them and a pending request's row left to that list.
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
const { FollowButton, FollowRequests, createCounts, createFollowed, decodeFollowing, following, followedKey, readAcross, isPublic, mayRead } = await import("../public/space/modules/following.tsx");
const { whoToFollow, decodeWhoToFollow } = await import("../public/space/modules/who-to-follow.tsx");
const { feed, decodeFeed } = await import("../public/space/modules/feed.tsx");
const { notifications, decodeNotifications } = await import("../public/space/modules/notifications.tsx");
type Thing = import("../src/views.ts").Thing;
type Action = import("../src/actions.ts").Action;
type Json = import("../src/actions.ts").Json;
type Notice = import("../src/notifications.ts").Notice;
type FollowingNeeds = import("../public/space/modules/following.tsx").FollowingNeeds;

const settled = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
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
const look = { style: "", composition: null };
const being = (id: string, props: Record<string, string> = {}): Thing => ({ id, held: true, kind: "being", name: id, props, typed: { kind: "being", name: id, posts: props.posts ?? null, follows: props.follows ?? null, stories: props.stories ?? null, notes: null, gallery: props.gallery ?? null, prefs: null, look } });
const role = (principal: string, roles: string[]) => ({ principal: { id: principal, name: principal }, roles });
const rel = (to: string) => ({ rel: "follows", to: { id: to, name: to }, pinned: false });

/** A world of things that changes as acts land, told to whoever listens. */
function world(things: Record<string, Thing>, links: Record<string, Thing[]> = {}) {
  const [v, setV] = createSignal(0);
  const listeners = new Set<() => void>();
  const changed = () => {
    setV(v() + 1);
    for (const l of listeners) l();
  };
  const acted: Action[] = [];
  const get = (id: string): Thing => things[id] ?? { id, held: false };
  return {
    acted,
    things,
    links,
    changed,
    version: v,
    n: (extra: Partial<FollowingNeeds> = {}): FollowingNeeds => ({
      changes: (l) => { listeners.add(l); return () => listeners.delete(l); },
      thing: (id) => Promise.resolve(get(id)),
      things: (joined) => Promise.resolve(joined.split(" ").map(get)),
      backlinks: (id) => Promise.resolve(links[id] ?? []),
      act: (a) => {
        acted.push(a);
        if (a.do === "relate" && a.scope === "my-follows") things["my-follows"] = { ...get("my-follows"), relations: [...(get("my-follows").relations ?? []), rel(a.to)] };
        if (a.do === "unrelate" && a.scope === "my-follows") things["my-follows"] = { ...get("my-follows"), relations: (get("my-follows").relations ?? []).filter((r) => r.to.id !== a.to) };
        changed();
        return Promise.resolve(a.do === "make" ? { ok: true, made: "made-follows" } : { ok: true });
      },
      me: () => "me",
      mine: () => "my-follows",
      shown: () => null,
      placeOpen: () => false,
      find: (text) => Promise.resolve(text === "tomek_ponds" ? { id: "tomek", name: "tomek" } : null),
      message: (who) => { acted.push({ do: "fetch", scope: `chat-with-${who}` }); return Promise.resolve({ ok: true }); },
      confirm: null,
      setting: () => ({ get: () => undefined, set: () => Promise.resolve({ ok: true }) }),
      person: (id) => `/u/${id}`,
      avatarOf: () => null,
      icon,
      ...extra,
    }),
  };
}

test("the button reads one relation: Follow, Follow back for someone who follows the viewer, Following, and Requested where their places aren't readable yet", async () => {
  const w = world({ "my-follows": { id: "my-follows", held: true, relations: [] }, tomek: being("tomek", { gallery: "tomek-gallery" }), "tomek-gallery": { id: "tomek-gallery", held: true }, priv: being("priv", { gallery: "priv-gallery" }) }, { me: [{ id: "tomek-follows", held: true, owner: { id: "tomek", name: "tomek" } }] });
  const o = decodeFollowing({ places: ["gallery"], back: "Follow Back" });
  const host = draw(() => (
    <>
      <div class="a"><FollowButton o={o} n={w.n()} who="tomek" name="tomek" /></div>
      <div class="b"><FollowButton o={o} n={w.n()} who="priv" name="priv" /></div>
      <div class="c"><FollowButton o={o} n={w.n()} who="me" name="me" /></div>
    </>
  ));
  await settled();
  const button = (c: string) => host.querySelector<HTMLButtonElement>(`.${c} .following-button`);
  expect(button("a")?.textContent).toBe("Follow Back");
  expect(button("b")?.dataset.state).toBe("follow");
  expect(button("c")).toBeNull();
  button("a")?.click();
  await settled();
  expect(w.acted.slice(0, 3)).toEqual([{ do: "relate", scope: "my-follows", rel: "follows", to: "tomek" }, { do: "invite", target: "my-follows", recipient: "tomek", roles: ["read"] }, { do: "fetch", scope: "tomek-gallery" }]);
  expect(button("a")?.dataset.state).toBe("following");
  expect(button("a")?.getAttribute("aria-pressed")).toBe("true");
  button("b")?.click();
  await settled();
  expect(button("b")?.dataset.state).toBe("requested");
  expect(button("b")?.textContent).toBe("Requested");
  // Pressing Requested takes the request back.
  button("b")?.click();
  await settled();
  expect(w.acted.at(-1)).toEqual({ do: "unrelate", scope: "my-follows", rel: "follows", to: "priv" });
});

test("a first follow makes the viewer's follows place, anyone reading it, and names it on their being; unfollowing asks first where the options ask", async () => {
  const w = world({ tomek: being("tomek", { posts: "tomek-posts" }), "tomek-posts": { id: "tomek-posts", held: true } });
  const [mine, setMine] = createSignal<string | null>(null);
  const asked: string[] = [];
  const n = w.n({ mine, confirm: (q) => { asked.push(q.title); return Promise.resolve(true); } });
  const o = decodeFollowing({ ask: "Unfollow {name}?", unfollow: "Unfollow" });
  const host = draw(() => <FollowButton o={o} n={n} who="tomek" name="@tomek_ponds" />);
  await settled();
  host.querySelector<HTMLButtonElement>(".following-button")?.click();
  await settled();
  expect(w.acted[0]).toEqual({ do: "make", kind: "follows", in: null, props: {}, relations: [], readers: ["*"], writers: [], admins: [], until: null });
  expect(w.acted[1]).toEqual({ do: "set", scope: "me", prop: "follows", value: "made-follows" });
  expect(w.acted[2]).toEqual({ do: "relate", scope: "made-follows", rel: "follows", to: "tomek" });
  w.things["my-follows"] = { id: "my-follows", held: true, relations: [rel("tomek")] };
  setMine("my-follows");
  w.changed();
  await settled();
  expect(host.querySelector(".following-unfollow")?.textContent).toBe("Unfollow");
  host.querySelector<HTMLButtonElement>(".following-button")?.click();
  await settled();
  expect(asked).toEqual(["Unfollow @tomek_ponds?"]);
  expect(w.acted.at(-1)).toEqual({ do: "unrelate", scope: "my-follows", rel: "follows", to: "tomek" });
});

test("counts: whom a person follows, and who follows them less requests a private account hasn't approved", async () => {
  const gallery: Thing = { id: "g", held: true, roles: [role("dae", ["admin"]), role("tomek", ["read"])] };
  const w = world({ dae: being("dae", { follows: "dae-follows", gallery: "g" }), "dae-follows": { id: "dae-follows", held: true, relations: [rel("tomek"), rel("priya")] }, g: gallery }, { dae: [{ id: "t-f", held: true, owner: { id: "tomek", name: "tomek" } }, { id: "s-f", held: true, owner: { id: "stranger", name: "stranger" } }] });
  const o = decodeFollowing({ places: ["gallery"] });
  let counts: { following: () => number | null; followers: () => number | null } | null = null;
  draw(() => {
    counts = createCounts(o, w.n(), () => "dae");
    return null;
  });
  await settled();
  const c = counts as unknown as { following: () => number | null; followers: () => number | null };
  expect(c.following()).toBe(2);
  expect(c.followers()).toBe(1);
  expect(isPublic(gallery)).toBe(false);
  expect(mayRead({ ...gallery, roles: [role("*", ["read"])] }, "stranger")).toBe(true);
});

test("follow requests: those who follow a private account and can't read it, oldest first; Confirm grants read on each place it grants, Delete keeps them out", async () => {
  const w = world({ me: being("me", { gallery: "g", stories: "s" }), g: { id: "g", held: true, roles: [role("tomek", ["read"])] }, s: { id: "s", held: true, roles: [role("tomek", ["read"])] } }, { me: [{ id: "tf", held: true, owner: { id: "tomek", name: "tomek" } }, { id: "gf", held: true, owner: { id: "gloria", name: "Gloria" } }, { id: "xf", held: true, owner: { id: "xavi", name: "xavi" } }] });
  const [declined, setDeclined] = createSignal<Json | undefined>(undefined);
  const n = w.n({ setting: (key) => (key === "follows.declined" ? { get: declined, set: (v) => { setDeclined(() => v); return Promise.resolve({ ok: true }); } } : { get: () => undefined, set: () => Promise.resolve({ ok: true }) }) });
  const o = decodeFollowing({ places: ["gallery"], grants: ["gallery", "stories"] });
  const host = draw(() => <FollowRequests o={o} n={n} />);
  await settled();
  expect(host.querySelector(".follow-requests-who")?.textContent).toBe("Gloria + 1 other");
  host.querySelector<HTMLButtonElement>(".follow-requests-open")?.click();
  expect([...host.querySelectorAll(".follow-request")].map((li) => li.getAttribute("data-who"))).toEqual(["gloria", "xavi"]);
  host.querySelector<HTMLButtonElement>('.follow-request[data-who="gloria"] .follow-request-confirm')?.click();
  await settled();
  expect(w.acted).toEqual([{ do: "grant", scope: "g", principal: "gloria", role: "read", until: null }, { do: "grant", scope: "s", principal: "gloria", role: "read", until: null }]);
  host.querySelector<HTMLButtonElement>('.follow-request[data-who="xavi"] .follow-request-decline')?.click();
  await settled();
  expect(declined()).toEqual(["xavi"]);
  expect([...host.querySelectorAll(".follow-request")].map((li) => li.getAttribute("data-who"))).toEqual(["gloria"]);
  // A public account has no requests.
  w.things.g = { id: "g", held: true, roles: [role("*", ["read"])] };
  w.changed();
  await settled();
  expect(host.querySelector(".follow-requests")).toBeNull();
});

test("going private grants each follower read before taking anyone's back; going public grants anyone read", async () => {
  const w = world({ me: being("me", { posts: "p" }), p: { id: "p", held: true, roles: [role("*", ["read"]), role("dae", ["read"])] } }, { me: [{ id: "df", held: true, owner: { id: "dae", name: "dae" } }, { id: "tf", held: true, owner: { id: "tomek", name: "tomek" } }] });
  const host = draw(() => following(decodeFollowing({ part: "privacy", privacy: "Protect your posts" }), w.n()).draw());
  await settled();
  const box = host.querySelector<HTMLInputElement>(".following-privacy-switch");
  expect(host.querySelector(".following-privacy-label")?.textContent).toBe("Protect your posts");
  expect(box?.checked).toBe(false);
  if (box === null) throw new Error("no switch");
  box.checked = true;
  box.dispatchEvent(new window.Event("change") as unknown as Event);
  await settled();
  expect(w.acted.filter((a) => a.do !== "fetch")).toEqual([{ do: "grant", scope: "p", principal: "tomek", role: "read", until: null }, { do: "revoke", scope: "p", principal: "*", role: "read", deny: false }]);
  w.things.p = { id: "p", held: true, roles: [role("dae", ["read"]), role("tomek", ["read"])] };
  w.changed();
  await settled();
  w.acted.length = 0;
  box.checked = false;
  box.dispatchEvent(new window.Event("change") as unknown as Event);
  await settled();
  expect(w.acted.filter((a) => a.do !== "fetch")).toEqual([{ do: "grant", scope: "p", principal: "*", role: "read", until: null }]);
});

test("the inbox is asked for once, and what others invited the viewer to read and isn't held is fetched", async () => {
  const w = world({ me: { ...being("me"), inbox: "inbox", invitations: [{ id: "tf", name: "follows" }, { id: "held", name: "x" }] }, held: { id: "held", held: true } });
  draw(() => following(decodeFollowing({}), w.n()).draw());
  await settled();
  expect(w.acted).toEqual([{ do: "fetch", scope: "inbox" }, { do: "fetch", scope: "tf" }]);
});

test("suggestions come from the same relation, each with the site's button, and stay once followed", async () => {
  const w = world({ "my-follows": { id: "my-follows", held: true, relations: [rel("dae")] } });
  const people = [being("dae"), being("tomek"), being("me")];
  let followed: () => readonly string[] | null = () => null;
  const host = draw(() => {
    followed = createFollowed(decodeFollowing({}), w.n());
    return whoToFollow(decodeWhoToFollow({ label: "Suggested for you" }), { changes: w.n().changes, held: () => Promise.resolve(people), me: () => "me", followed: () => followed(), follow: (who) => <button type="button" class="following-button" data-who={who.id} />, person: (id) => `/u/${id}`, avatarOf: () => null }).draw();
  });
  await settled();
  expect([...host.querySelectorAll(".following-button")].map((b) => b.getAttribute("data-who"))).toEqual(["tomek"]);
  expect(host.querySelector(".card-title")?.textContent).toBe("Suggested for you");
  w.things["my-follows"] = { id: "my-follows", held: true, relations: [rel("dae"), rel("tomek")] };
  w.changed();
  await settled();
  expect([...host.querySelectorAll(".following-button")].map((b) => b.getAttribute("data-who"))).toEqual(["tomek"]);
});

test("a feed reads the source it's handed: a key asked of a read, merged messages for no container", async () => {
  const asked: string[] = [];
  const post = (id: string): Thing => ({ id, held: true, kind: "message", owner: { id: "dae", name: "dae" }, at: Number(id.slice(1)), typed: { kind: "message", text: id, title: null, image: null, attachments: [], published: null, replyTo: null } });
  const read = readAcross((scope, relation, places, also) => {
    asked.push(JSON.stringify([scope, relation, places, also]));
    return Promise.resolve([post("p1"), post("p2"), { id: "x", held: true, kind: "mark" }]);
  });
  const o = decodeFollowing({ places: ["gallery"] });
  const host = draw(() => feed(decodeFeed({ source: "followed" }), {
    changes: () => () => undefined,
    thing: (id) => Promise.resolve({ id, held: false }),
    source: { read, ask: () => ({ key: followedKey(o, "my-follows", "me"), container: null }) },
    page: () => Promise.resolve({ ids: [], next: undefined }),
    things: () => Promise.resolve([]),
    provide: () => () => undefined,
    go: () => undefined,
    mine: () => ({ id: "me" }),
    shown: () => ({ id: "home", held: true }),
    focus: () => null,
    order: () => "newest",
    like: null,
    linkTo: (id) => `/p/${id}`,
    up: () => "/",
    only: () => null,
    keep: () => null,
    drawItem: (t) => <span class="drawn">{t.id}</span>,
    motion: { settle: () => undefined } as unknown as import("../public/space/modules/feed.tsx").FeedNeeds["motion"],
    reached: null,
    startAt: null,
    say: () => undefined,
  }).draw());
  await settled();
  expect(asked).toEqual([JSON.stringify(["my-follows", "follows", ["gallery"], ["me"]])]);
  expect([...host.querySelectorAll(".drawn")].map((e) => e.textContent).sort()).toEqual(["p1", "p2"]);
});

test("notices: lists other parts bring are drawn above the rows, and a pending request's follow row is left to that list", async () => {
  const at = Date.now();
  const notice = (item: string, by: string, causes: string[]): Notice => ({ item, by, at, about: "me", causes, places: ["being"] });
  const answer = { notices: [notice("a", "gloria", ["rel/follows"]), notice("b", "tomek", ["rel/follows"])], things: [{ id: "b", held: true, owner: { id: "tomek", name: "tomek" } }] };
  const o = decodeNotifications({ above: ["follow-requests", "nothing"], requests: ["rel/follows"], shown: [], tabs: [{ label: "All", causes: ["*"] }] });
  const host = draw(() => notifications(o, {
    avatarOf: () => null,
    changes: () => () => undefined,
    notices: () => Promise.resolve(answer),
    thing: (id) => Promise.resolve({ id, held: false }),
    seen: { get: () => 0, set: () => Promise.resolve({ ok: true }) },
    drawItem: () => <span />,
    linkTo: (id) => `/p/${id}`,
    icon,
    pending: (by) => by === "gloria",
    lists: (name) => (name === "follow-requests" ? () => <p class="requests-here" /> : null),
  }).draw());
  await settled();
  expect(host.querySelectorAll(".requests-here").length).toBe(1);
  expect(host.querySelectorAll(".notification").length).toBe(1);
  expect(host.querySelector(".notification-who")?.textContent).toBe("tomek");
});

const { lists, decodeLists, listKey, makeList } = await import("../public/space/modules/lists.tsx");
const { notifyFrom, decodeNotifyFrom, chosen } = await import("../public/space/modules/notify-from.tsx");
const { siteNav, decodeSiteNav } = await import("../public/space/modules/site-nav.tsx");
type ListsNeeds = import("../public/space/modules/lists.tsx").ListsNeeds;

const list = (id: string, name: string, members: string[], open = true): Thing => ({ id, held: true, kind: "people-list", name, props: { name, description: "" }, relations: members.map((m) => ({ rel: "member", to: { id: m, name: m }, pinned: false })), roles: open ? [role("*", ["read"])] : [role("me", ["admin"])] });

function listsWorld(place: Thing | null, space: Thing, adding: { id: string; name: string } | null = null) {
  const acted: Action[] = [];
  const went: string[] = [];
  const n: ListsNeeds = {
    changes: () => () => undefined,
    thing: (id) => Promise.resolve(id === place?.id ? place : { id, held: false }),
    act: (a) => {
      acted.push(a);
      return Promise.resolve(a.do === "make" ? { ok: true, made: a.kind === "lists" ? "my-lists" : "new-list" } : { ok: true });
    },
    me: () => "me",
    mine: () => place?.id ?? null,
    space: () => space,
    adding: () => adding,
    close: () => undefined,
    linkTo: (id) => `/i/lists/${id}`,
    go: (url) => went.push(url),
    icon,
  };
  return { n, acted, went };
}

test("lists: the viewer's lists with their members counted and the private ones marked; a list's header; its feed key", async () => {
  const place: Thing = { id: "my-lists", held: true, contains: [list("l1", "pond people", ["tomek", "dae"]), list("l2", "secret", ["wren"], false)] };
  const o = decodeLists({ members: "{n} Members" });
  const w = listsWorld(place, being("me"));
  const host = draw(() => lists(o, w.n).draw());
  await settled();
  expect([...host.querySelectorAll(".lists-item")].map((li) => li.textContent)).toEqual(["pond people2 Members", "secret1 Members"]);
  expect(host.querySelectorAll(".lists-private").length).toBe(1);
  expect(host.querySelector(".lists-link")?.getAttribute("href")).toBe("/i/lists/l1");
  const header = draw(() => lists(decodeLists({ part: "header" }), listsWorld(place, list("l1", "pond people", ["tomek", "dae"])).n).draw());
  expect(header.querySelector(".list-name")?.textContent).toBe("pond people");
  expect(header.querySelector(".list-count")?.textContent).toBe("2 Members");
  expect(listKey(o, list("l1", "x", []))).toBe(JSON.stringify(["l1", "member", ["posts"], []]));
  expect(listKey(o, being("me"))).toBeNull();
});

test("making a list makes the viewer's lists place first, named on their being, then a list anyone or only they may read", async () => {
  const w = listsWorld(null, being("me"));
  expect((await makeList(w.n, "frogs", "", true)).ok).toBe(true);
  expect(w.acted).toEqual([
    { do: "make", kind: "lists", in: null, props: {}, relations: [], readers: ["*"], writers: [], admins: [], until: null },
    { do: "set", scope: "me", prop: "lists", value: "my-lists" },
    { do: "make", kind: "people-list", in: "my-lists", props: { name: "frogs", description: "" }, relations: [], readers: [], writers: [], admins: [], until: null },
  ]);
});

test("the lists dialog adds the person to a list and takes them off", async () => {
  const place: Thing = { id: "my-lists", held: true, contains: [list("l1", "pond people", ["tomek"])] };
  const w = listsWorld(place, being("wren"), { id: "wren", name: "wren" });
  const host = draw(() => lists(decodeLists({ part: "dialog", add: "Pick a List" }), w.n).draw());
  await settled();
  expect(document.querySelector(".lists-dialog h2")?.textContent).toBe("Pick a List");
  const box = document.querySelector<HTMLInputElement>(".lists-dialog .lists-pick input");
  expect(box?.checked).toBe(false);
  box?.click();
  await settled();
  expect(w.acted).toEqual([{ do: "relate", scope: "l1", rel: "member", to: "wren" }]);
  host.remove();
});

test("notifications from: each cause's choice is kept in the viewer's notify.from, a cause not set heard from everyone", async () => {
  const [v, setV] = createSignal<Json | undefined>(undefined);
  const o = decodeNotifyFrom({ rows: [{ label: "Likes", cause: "born/message/mark/like", choices: [{ label: "Off", from: "none" }, { label: "From profiles I follow", from: "follows" }, { label: "From everyone", from: "everyone" }] }] });
  const host = draw(() => notifyFrom(o, { setting: { get: v, set: (x) => { setV(() => x); return Promise.resolve({ ok: true }); } } }).draw());
  expect(host.querySelector<HTMLInputElement>('input[value="everyone"]')?.checked).toBe(true);
  host.querySelector<HTMLInputElement>('input[value="follows"]')?.click();
  await settled();
  expect(v()).toEqual({ "born/message/mark/like": "follows" });
  expect(chosen(v(), "born/message/message")).toBe("everyone");
});

test("More opens a menu of the pages it lists that the site has, by the names the site gives them", async () => {
  const host = draw(() => siteNav(decodeSiteNav({ items: ["home", "more"], more: ["lists", "settings", "nowhere"], labels: { settings: "Settings and privacy" } }), { linkTo: (name) => (name === "nowhere" ? null : `/${name}`), current: () => "home", act: null, logo: () => null, badge: () => 0, icon }).draw());
  const more = host.querySelector<HTMLButtonElement>('button.site-nav-item[data-page="more"]');
  expect(more?.getAttribute("aria-haspopup")).toBe("menu");
  more?.click();
  await settled();
  expect([...host.querySelectorAll(".site-nav-more-item")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Lists", "/lists"], ["Settings and privacy", "/settings"]]);
});

test("a feed over a place the viewer may not read says so, in the site's words", () => {
  const host = draw(() => feed(decodeFeed({ closed: "These posts are protected", closedNote: "Only approved followers can see these posts." }), {
    changes: () => () => undefined,
    thing: (id) => Promise.resolve({ id, held: false }),
    source: { read: () => Promise.resolve([]), ask: () => ({ key: "p", container: "p" }) },
    page: () => Promise.resolve({ ids: [], next: undefined }),
    things: () => Promise.resolve([]),
    provide: () => () => undefined,
    go: () => undefined,
    mine: () => ({ id: "me" }),
    shown: () => ({ id: "p", held: false }),
    focus: () => null,
    order: () => "newest",
    like: null,
    linkTo: (id) => id,
    up: () => "/",
    only: () => null,
    keep: () => null,
    drawItem: () => <span />,
    motion: { settle: () => undefined } as unknown as import("../public/space/modules/feed.tsx").FeedNeeds["motion"],
    reached: null,
    startAt: null,
    say: () => undefined,
  }).draw());
  expect(host.querySelector(".closed-title")?.textContent).toBe("These posts are protected");
  expect(host.querySelector(".closed-note")?.textContent).toBe("Only approved followers can see these posts.");
});

test("friends: both relating is a friend, one side a request; Accept relates back, Ignore keeps them out, Remove takes the viewer's half and ignores theirs; Add Friend by handle", async () => {
  const owned = (id: string, owner: string): Thing => ({ id, held: true, owner: { id: owner, name: owner } });
  const w = world({ "my-follows": { id: "my-follows", held: true, relations: [{ rel: "friends", to: { id: "tomek", name: "tomek" }, pinned: false }, { rel: "friends", to: { id: "wren", name: "wren" }, pinned: false }] } }, { me: [owned("tf", "tomek"), owned("df", "dae")] });
  const [ignored, setIgnored] = createSignal<Json | undefined>(undefined);
  const n = w.n({ setting: (key) => (key === "friends.declined" ? { get: ignored, set: (v) => { setIgnored(() => v); return Promise.resolve({ ok: true }); } } : { get: () => undefined, set: () => Promise.resolve({ ok: true }) }) });
  const o = decodeFollowing({ rel: "friends", part: "friends", places: [] });
  const host = draw(() => following(o, n).draw());
  await settled();
  expect([...host.querySelectorAll(".friend")].map((f) => f.getAttribute("data-who"))).toEqual(["tomek"]);
  expect(host.querySelector(".friends-heading")?.textContent).toBe("All friends — 1");
  [...host.querySelectorAll<HTMLButtonElement>(".friends-tab")].find((b) => b.textContent.startsWith("Pending"))?.click();
  await settled();
  expect([...host.querySelectorAll(".friend")].map((f) => [f.getAttribute("data-who"), f.querySelector(".friend-note")?.textContent])).toEqual([["dae", "Incoming Friend Request"], ["wren", "Outgoing Friend Request"]]);
  host.querySelector<HTMLButtonElement>('.friend[data-who="dae"] .friend-accept')?.click();
  await settled();
  expect(w.acted.slice(0, 2)).toEqual([{ do: "relate", scope: "my-follows", rel: "friends", to: "dae" }, { do: "invite", target: "my-follows", recipient: "dae", roles: ["read"] }]);
  host.querySelector<HTMLButtonElement>('.friend[data-who="wren"] .friend-cancel')?.click();
  await settled();
  expect(w.acted.at(-1)).toEqual({ do: "unrelate", scope: "my-follows", rel: "friends", to: "wren" });
  [...host.querySelectorAll<HTMLButtonElement>(".friends-tab")].find((b) => b.textContent === "All")?.click();
  await settled();
  host.querySelector<HTMLButtonElement>('.friend[data-who="tomek"] .friend-remove')?.click();
  await settled();
  expect(w.acted.at(-1)).toEqual({ do: "unrelate", scope: "my-follows", rel: "friends", to: "tomek" });
  expect(ignored()).toEqual(["tomek"]);
  [...host.querySelectorAll<HTMLButtonElement>(".friends-tab")].find((b) => b.textContent === "Add Friend")?.click();
  await settled();
  const input = host.querySelector<HTMLInputElement>(".friends-add input");
  if (input === null) throw new Error("no field");
  input.value = "nobody";
  input.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event);
  host.querySelector<HTMLFormElement>(".friends-add")?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }) as unknown as Event);
  await settled();
  expect(host.querySelector(".friends-add-said")?.textContent).toBe("Hm, didn't work. Double check that the username is correct.");
  input.value = "tomek_ponds";
  input.dispatchEvent(new window.Event("input", { bubbles: true }) as unknown as Event);
  host.querySelector<HTMLFormElement>(".friends-add")?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }) as unknown as Event);
  await settled();
  expect(host.querySelector(".friends-add-said")?.textContent).toBe("Success! Your friend request to tomek was sent.");
});
