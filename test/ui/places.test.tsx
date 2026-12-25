/** Making places and coming into them, drawn against fakes of what each module needs: the space's menu, new channels and spaces, invitations, and what a newcomer meets. */
import { expect, test } from "bun:test";
import type { Json } from "../../client/index.ts";
import type { ChannelType } from "../../ui/modules/create-channel.tsx";
import type { Welcome } from "../../ui/modules/onboarding.tsx";
import { calls, draw, fill, icon, one, press, settled, submit, texts } from "./draw.ts";

const { createSignal } = await import("solid-js");
const { spaceMenu } = await import("../../ui/modules/space-menu.tsx");
const { createChannel, createChannelOptions } = await import("../../ui/modules/create-channel.tsx");
const { createSpace, createSpaceOptions } = await import("../../ui/modules/create-space.tsx");
const { invite, inviteOptions } = await import("../../ui/modules/invite.tsx");
const { acceptInvite, acceptInviteOptions } = await import("../../ui/modules/accept-invite.tsx");
const { onboarding, onboardingOptions } = await import("../../ui/modules/onboarding.tsx");

test("the space's menu offers what the viewer may do, and closes as one is chosen", async () => {
  const run = calls<[]>();
  const host = draw(() => spaceMenu({ name: () => "pond", entries: () => [{ what: "invite", label: "Invite people", icon: "x", run: () => void run.run() }], icon }).draw());
  await press(host, ".space-menu-open");
  await press(host, '[data-menu="invite"]');
  expect(run.of.length).toBe(1);
  expect(host.querySelector(".space-menu-list")).toBeNull();
});

const TYPES: Json = [{ label: "Text", style: "chat" }, { label: "Announcement", style: "announce", kept: true }];
const channel = (mayKeep: boolean) => {
  const made: [string, string, boolean][] = [];
  const went: string[] = [];
  const [opened, setOpened] = createSignal<{ list: string } | null>({ list: "Text channels" });
  const host = draw(() => createChannel(createChannelOptions.decode({ types: TYPES }), {
    opened, mayKeep: () => mayKeep, close: () => { setOpened(null); }, goTo: (id) => { went.push(id); }, icon,
    make: (t: ChannelType, name, hidden) => { made.push([t.style, name, hidden]); return Promise.resolve(name === "taken" ? { ok: false, reason: "There is one." } : { ok: true, thing: "new" }); },
  }).draw());
  return { host, made, went };
};

test("a channel's name is written as Discord writes it; one that's refused stays open, and one that's made is gone to", async () => {
  const { host, made, went } = channel(true);
  expect(texts(host, ".create-channel-within")).toEqual(["in Text channels"]);
  await fill(host, 'input[name="name"]', "Taken");
  await submit(host, "form");
  expect(texts(host, "[data-failed]")).toEqual(["There is one."]);
  await fill(host, 'input[name="name"]', "Heron Art ");
  await press(host, ".create-channel-type:nth-of-type(2) input");
  await press(host, ".create-channel-private input");
  await submit(host, "form");
  expect(made).toEqual([["chat", "taken", false], ["announce", "heron-art", true]]);
  expect(went).toEqual(["new"]);
  expect(host.querySelector("form")).toBeNull();
});

test("whoever doesn't keep order in the space isn't offered a channel that's only for those who do", () => {
  const { host } = channel(false);
  expect(texts(host, ".create-channel-type-label")).toEqual(["Text"]);
  expect(host.querySelector(".create-channel-private")).toBeNull();
});

test("a new space is offered a name by its maker's, and is gone to once made", async () => {
  const went: string[] = [];
  const make = calls<[string, string]>();
  const host = draw(() => createSpace(createSpaceOptions.decode({}), { make: async (name, about) => ({ ...(await make.run(name, about)), thing: "server" }), myName: () => "priya", goTo: (id) => { went.push(id); }, icon }).draw());
  await press(host, "button.create-space");
  expect(one<HTMLInputElement>(host, 'input[name="name"]').value).toBe("priya's server");
  await submit(host, "form");
  expect(make.of).toEqual([["priya's server", ""]]);
  expect(went).toEqual(["server"]);
});

test("an invitation is made as the dialog opens, saying how long it lasts, or why there's none", async () => {
  const drawn = (r: { ok: true; link: string } | { ok: false; reason: string }) => draw(() => invite(inviteOptions.decode({ days: 1, uses: 2 }), { make: () => Promise.resolve(r), name: () => "pond", isOpen: () => true, close: () => undefined, icon }).draw());
  const host = drawn({ ok: true, link: "https://x/invite/abc" });
  await settled();
  expect(one<HTMLInputElement>(host, ".space-invite-link").value).toBe("https://x/invite/abc");
  expect(one(host, ".space-invite-note").textContent).toStartWith("Works 2 times and expires in 1 day.");
  const refused = drawn({ ok: false, reason: "You may not." });
  await settled();
  expect(texts(refused, ".problem")).toEqual(["You may not."]);
});

test("accepting an invitation goes to where it's to; one that no longer works says so", async () => {
  const went: string[] = [];
  let works = false;
  const host = draw(() => acceptInvite(acceptInviteOptions.decode({}), { code: () => "abc", accept: () => Promise.resolve(works ? { ok: true, thing: "pond" } : { ok: false, reason: "It no longer works." }), goTo: (id) => { went.push(id); } }).draw());
  await press(host, "button");
  expect(texts(host, "[data-failed]")).toEqual(["It no longer works."]);
  works = true;
  await press(host, "button");
  expect(went).toEqual(["pond"]);
});

const option = (id: string, mine = false) => ({ id, title: id, about: "", emoji: "", mine });
const WELCOME: Welcome = {
  words: "hello", rules: ["be nice"], agreed: false,
  asks: [
    { id: "why", title: "Why?", single: true, required: true, first: true, options: [option("frogs"), option("herons")] },
    { id: "later", title: "Later?", single: false, required: false, first: false, options: [option("a", true), option("b")] },
  ],
};

test("a newcomer meets the questions asked first, has to answer one that's required, then agrees to the rules; later all are answered again", async () => {
  const [welcome, setWelcome] = createSignal<Welcome | null>(WELCOME);
  const choose = calls<[string, readonly string[]]>();
  const agree = calls<[]>();
  const host = draw(() => onboarding(onboardingOptions.decode({}), { welcome, member: () => true, keeper: () => false, space: () => "pond", choose: choose.run, agree: () => { setWelcome({ ...WELCOME, agreed: true }); return agree.run(); }, icon }).draw());
  const next = () => one<HTMLButtonElement>(host, ".onboarding-next");
  expect(texts(host, ".onboarding-welcome")).toEqual(["Welcome to pond!"]);
  expect(next().disabled).toBe(true);
  await press(host, '[data-option="frogs"]');
  await press(host, '[data-option="herons"]');
  expect(texts(host, '.onboarding-option[aria-pressed="true"]')).toEqual(["herons"]);
  await press(host, ".onboarding-next");
  expect(next().disabled).toBe(true);
  await press(host, ".onboarding-agree input");
  await press(host, ".onboarding-next");
  expect(choose.of).toEqual([["why", ["herons"]]]);
  expect(agree.of.length).toBe(1);
  expect(host.querySelector(".onboarding-flow")).toBeNull();
  await press(host, ".onboarding-open");
  await press(host, '[data-option="frogs"]');
  await press(host, ".onboarding-next");
  await press(host, '[data-option="b"]');
  await press(host, ".onboarding-next");
  expect(choose.of.slice(1)).toEqual([["why", ["frogs"]], ["later", ["a", "b"]]]);
  expect(agree.of.length).toBe(1);
});

test("whoever makes the welcome doesn't meet it", () => {
  const host = draw(() => onboarding(onboardingOptions.decode({}), { welcome: () => WELCOME, member: () => true, keeper: () => true, space: () => "pond", choose: calls<[string, readonly string[]]>().run, agree: calls<[]>().run, icon }).draw());
  expect(host.querySelector(".onboarding-flow")).toBeNull();
  expect(texts(host, ".onboarding-open")).toEqual(["Channels & Roles"]);
});
