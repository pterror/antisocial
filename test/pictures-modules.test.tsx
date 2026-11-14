/**
 * Pictures drawn and changed against fakes of the shapes each part declares (no session, no API):
 * an avatar draws its picture once it has loaded and its fallback until then or without one, and
 * applies only its latest picture; bylines, member lists and cards draw what `avatarOf` answers, the
 * card only for whoever it's latest open for; a picture chooser uploads into the thing its `into`
 * names, says progress and failure in place, and tries again.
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
const { Avatar, Banner } = await import("../public/common.tsx");
const { byline, decodeByline } = await import("../public/space/modules/byline.tsx");
const { members, decodeMembers } = await import("../public/space/modules/members.tsx");
const { personCard } = await import("../public/space/modules/person-card.tsx");
const { PictureChooser } = await import("../public/space/picture.tsx");
const { ProfilePictures } = await import("../public/space/identity.tsx");
type Thing = import("../src/views.ts").Thing;
type Picture = import("../src/kinds.ts").Picture;
type Action = import("../src/actions.ts").Action;
type Outcome = import("../src/actions.ts").Outcome;

const settled = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0));
};
const icon = (meaning: string, label?: string) => {
  const i = document.createElement("i");
  i.dataset.icon = meaning;
  if (label !== undefined) i.setAttribute("aria-label", label);
  return i;
};
const draw = (node: () => import("solid-js").JSX.Element): HTMLElement => {
  const host = document.createElement("div");
  document.body.append(host);
  render(node, host);
  return host;
};
const fire = (el: Element | null | undefined, type: string) => el?.dispatchEvent(new DomEvent(type));
const pic = (scope: string, prop = "avatar"): Picture => ({ scope, prop, blob: `${scope}-hash`, type: "image/png" });
const url = (p: Picture) => `/pic/${p.scope}/${p.prop}`;

test("an avatar shows its initial until its picture loads, the picture after, and the site's default without one", () => {
  const [src, setSrc] = createSignal<string | null>(null);
  const host = draw(() => <Avatar id="dae" name="dae" size={40} src={src()} />);
  const box = () => host.querySelector(".avatar");
  expect(box()?.getAttribute("data-picture")).toBe("none");
  expect(box()?.querySelector("img")).toBeNull();
  expect(box()?.textContent).toBe("D");
  setSrc("/a.png");
  const a = box()?.querySelector("img");
  expect(a?.getAttribute("src")).toBe("/a.png");
  expect(box()?.getAttribute("data-picture")).toBe("loading");
  expect(box()?.textContent).toBe("D");
  fire(a, "load");
  expect(box()?.getAttribute("data-picture")).toBe("shown");
  expect(box()?.getAttribute("style")).toContain("--avatar-size: 40px");
  fire(box()?.querySelector("img"), "error");
  expect(box()?.getAttribute("data-picture")).toBe("none");
});

test("an avatar's picture that loads after another was asked for isn't shown", async () => {
  const [src, setSrc] = createSignal<string | null>("/old.png");
  const host = draw(() => <Avatar id="dae" name="dae" src={src()} />);
  const old = host.querySelector("img");
  setSrc("/new.png");
  const now = host.querySelector("img");
  expect(now?.getAttribute("src")).toBe("/new.png");
  fire(old, "load");
  expect(host.querySelector(".avatar")?.getAttribute("data-picture")).toBe("loading");
  fire(now, "load");
  expect(host.querySelector(".avatar")?.getAttribute("data-picture")).toBe("shown");
  await settled();
});

test("a banner draws its picture over its colour once loaded, and only its colour without one", () => {
  const [src, setSrc] = createSignal<string | null>(null);
  const host = draw(() => <Banner class="profile-banner" colour="#123456" src={src()} />);
  const box = () => host.querySelector(".profile-banner");
  expect(box()?.getAttribute("data-picture")).toBe("none");
  expect(box()?.getAttribute("style")).toContain("--banner: #123456");
  setSrc("/b.png");
  fire(box()?.querySelector("img"), "load");
  expect(box()?.getAttribute("data-picture")).toBe("shown");
});

test("bylines and member lists draw the picture avatarOf gives, as the space shows each person", () => {
  const avatarOf = (who: { id: string; avatar?: Picture }) => (who.avatar === undefined ? null : url(who.avatar));
  const item: Thing = { id: "m1", held: true, kind: "message", owner: { id: "dae", name: "dae", avatar: pic("dae-profile") } };
  const bare: Thing = { id: "m2", held: true, kind: "message", owner: { id: "gloria", name: "Gloria" } };
  const by = byline(decodeByline({}), { linkTo: () => "#", person: () => undefined, nameOf: (w) => w.name, flairOf: () => null, avatarOf, colourOf: () => null });
  const host = draw(() => (
    <>
      {by.item(item)}
      {by.item(bare)}
    </>
  ));
  const [first, second] = [...host.querySelectorAll(".byline .avatar")];
  expect(first?.querySelector("img")?.getAttribute("src")).toBe("/pic/dae-profile/avatar");
  expect(second?.getAttribute("data-picture")).toBe("none");

  const space: Thing = { id: "s", held: true, kind: "place.server", roles: [{ principal: { id: "tomek", name: "tomek", avatar: pic("tomek-profile") }, roles: ["read"] }, { principal: { id: "dae", name: "dae" }, roles: ["read"] }] };
  const here = { tomek: pic("tomek-server-profile") } as Record<string, Picture | undefined>;
  const list = draw(() => members(decodeMembers({}), { space: () => space, shown: () => null, person: () => undefined, nameOf: (w) => w.name, avatarOf: (who) => { const p = here[who.id] ?? who.avatar; return p === undefined ? null : url(p); }, presence: null, listed: () => [], colourOf: () => null }).draw());
  const shown = [...list.querySelectorAll(".member")].map((m) => [m.textContent, m.querySelector("img")?.getAttribute("src") ?? null]);
  expect(shown).toEqual([["Ttomek", "/pic/tomek-server-profile/avatar"], ["Ddae", null]]);
});

test("a person card draws the picture of whoever it's latest open for, though an earlier answer comes later", async () => {
  const being = (id: string): Thing => ({ id, held: true, kind: "being", typed: { kind: "being", name: id, posts: null, follows: null, stories: null, notes: null, gallery: null, prefs: null, look: { composition: null, style: "" } }, profile: { id: `${id}-profile`, here: false, name: id, handle: id, bio: "", pronouns: "", banner: "", flair: "", tag: "", avatar: pic(`${id}-profile`), bannerImage: pic(`${id}-profile`, "bannerImage") } });
  const waiting = new Map<string, (t: Thing) => void>();
  const [open, setOpen] = createSignal<{ id: string; from: null } | null>({ id: "dae", from: null });
  const card = personCard(undefined, {
    presence: null,
    changes: () => () => undefined,
    thing: (id) => new Promise<Thing>((resolve) => { waiting.set(id, resolve); }),
    held: () => Promise.resolve([]),
    act: () => Promise.resolve({ ok: true }),
    me: () => "me",
    space: () => ({ id: "s", held: true }),
    open,
    close: () => undefined,
    full: () => undefined,
    goTo: () => undefined,
    icon,
    avatarOf: (who) => (who.avatar === undefined ? null : url(who.avatar)),
    picture: url,
  });
  const host = draw(() => card.draw());
  await settled();
  setOpen({ id: "tomek", from: null });
  await settled();
  waiting.get("tomek")?.(being("tomek"));
  await settled();
  waiting.get("dae")?.(being("dae"));
  await settled();
  expect(host.querySelector(".person-head .avatar img")?.getAttribute("src")).toBe("/pic/tomek-profile/avatar");
  expect(host.querySelector(".person-banner img")?.getAttribute("src")).toBe("/pic/tomek-profile/bannerImage");
});

const fileInput = (host: HTMLElement) => host.querySelector<HTMLInputElement>(".picture-input");
const choose = (input: HTMLInputElement | null, file: File) => {
  if (input === null) throw new Error("no file input");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new DomEvent("change"));
};

test("a chosen picture is uploaded into what `into` names, with its progress and failure in place, and tried again", async () => {
  const sent: { scope: string; prop: string; size: number }[] = [];
  let answer: (o: Outcome) => void = () => undefined;
  let progress: (sent: number, total: number) => void = () => undefined;
  const n = {
    upload: (scope: string, prop: string, file: Blob, p: (sent: number, total: number) => void) => {
      sent.push({ scope, prop, size: file.size });
      progress = p;
      return new Promise<Outcome>((resolve) => { answer = resolve; });
    },
    act: () => Promise.resolve<Outcome>({ ok: true }),
    icon,
  };
  const host = draw(() => (
    <PictureChooser label="Change avatar" prop="avatar" aspect={null} own={false} into={() => Promise.resolve({ ok: true, scope: "my-profile" })} n={n}>
      <span class="avatar" />
    </PictureChooser>
  ));
  choose(fileInput(host), new File(["not a picture"], "notes.txt", { type: "text/plain" }));
  expect(host.querySelector(".picture-failed")?.textContent).toContain("isn't a picture");
  expect(sent).toEqual([]);

  choose(fileInput(host), new File(["PNG....."], "me.png", { type: "image/png" }));
  await settled();
  expect(sent).toEqual([{ scope: "my-profile", prop: "avatar", size: 8 }]);
  progress(4, 8);
  expect(host.querySelector(".picture-chooser")?.getAttribute("data-state")).toBe("uploading");
  expect(host.querySelector<HTMLProgressElement>(".picture-progress")?.getAttribute("value")).toBe("4");
  answer({ ok: false, reason: "That file is larger than this node takes." });
  await settled();
  expect(host.querySelector(".picture-failed")?.textContent).toContain("larger than this node takes");
  host.querySelector<HTMLButtonElement>(".picture-retry")?.click();
  await settled();
  expect(sent.length).toBe(2);
  answer({ ok: true });
  await settled();
  expect(host.querySelector(".picture-chooser")?.getAttribute("data-state")).toBe("idle");
  expect(host.querySelector(".picture-failed")).toBeNull();
});

test("Edit profile's pictures make the profile first where there's none, once for both, and offer removing only its own", async () => {
  const acts: Action[] = [];
  const sent: string[] = [];
  const n = {
    upload: (scope: string, prop: string) => { sent.push(`${prop} → ${scope}`); return Promise.resolve<Outcome>({ ok: true }); },
    act: (a: Action) => { acts.push(a); return Promise.resolve<Outcome>(a.do === "make" ? { ok: true, made: "new-profile" } : { ok: true }); },
    icon,
    picture: url,
  };
  const me = { id: "gloria", profile: null, name: "Gloria", handle: null, pronouns: "", bio: "", banner: null, since: 0 };
  const host = draw(() => <ProfilePictures me={me} pictures={["avatar", "bannerImage"]} removable={["avatar", "bannerImage"]} crop={false} size={112} n={n} />);
  expect(host.querySelectorAll(".picture-remove").length).toBe(0);
  const [banner, avatar] = [...host.querySelectorAll<HTMLInputElement>(".picture-input")];
  choose(banner ?? null, new File(["b"], "b.png", { type: "image/png" }));
  choose(avatar ?? null, new File(["a"], "a.png", { type: "image/png" }));
  await settled();
  expect(acts.filter((a) => a.do === "make").length).toBe(1);
  expect(sent.sort()).toEqual(["avatar → new-profile", "bannerImage → new-profile"]);

  const withPictures = { ...me, id: "dae", profile: "dae-profile", avatar: pic("dae-profile"), bannerImage: pic("someone-elses", "bannerImage") };
  const mine = draw(() => <ProfilePictures me={withPictures} pictures={["avatar", "bannerImage"]} removable={["avatar", "bannerImage"]} crop={false} size={112} n={n} />);
  expect([...mine.querySelectorAll(".picture-chooser")].map((c) => [c.getAttribute("data-prop"), c.querySelector(".picture-remove") !== null])).toEqual([["bannerImage", false], ["avatar", true]]);
  mine.querySelector<HTMLButtonElement>(".picture-remove")?.click();
  await settled();
  expect(acts.at(-1)).toEqual({ do: "set", scope: "dae-profile", prop: "avatar", value: null });
});
