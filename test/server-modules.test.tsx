/**
 * Round 20's server modules drawn against fakes of the shapes each declares: the bell's default and
 * mute, Forward's search, places, note and files, pins, the space's emoji page, its invites and its
 * audit log. Each acts only through what it's handed and says failures in place.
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
const { notifySettings, decodeNotifySettings, mutedAt } = await import("../public/space/modules/notify-settings.tsx");
const { shareTo, decodeShareTo, share } = await import("../public/space/modules/share-to.tsx");
const { pins, decodePins, pin, pinning, pinnedIn } = await import("../public/space/modules/pins.tsx");
const { emojiSettings, decodeEmoji, nameFromFile, renameEmoji, uploadEmoji } = await import("../public/space/modules/emoji.tsx");
const { spaceInvitesSection, decodeSpaceInvites, untilIn } = await import("../public/space/modules/space-invites.tsx");
const { auditLogSection, decodeAuditLog, rowsOf, words } = await import("../public/space/modules/audit-log.tsx");
type Thing = import("../src/views.ts").Thing;
type AuditEntry = import("../src/views.ts").AuditEntry;
type Action = import("../src/actions.ts").Action;
type Json = import("../src/actions.ts").Json;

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
const cell = (v?: Json) => {
  const [get, set] = createSignal<Json | undefined>(v);
  return { get, set: (x: Json) => { set(() => x); return Promise.resolve({ ok: true as const }); } };
};
const type = (el: HTMLInputElement | null | undefined, value: string, event = "input") => {
  if (!el) throw new Error("no field");
  el.value = value;
  el.dispatchEvent(new DomEvent(event, { bubbles: true }));
};
const place = (id: string, kind: string, name: string, contains: Thing[] = []): Thing => ({ id, held: true, kind, name, typed: { kind: "place", place: kind, name, topic: "", columns: [], look: { composition: null, style: "" } }, contains });
const message = (id: string, text: string, extra: Partial<Thing> = {}): Thing => ({ id, held: true, kind: "message", owner: { id: "dae", name: "dae" }, at: 1000, typed: { kind: "message", text, title: null, image: null, attachments: [], published: null, replyTo: null }, ...extra });

test("the bell words each target's default as the composition says, shows what it amounts to, and mutes for a time", async () => {
  const setting = cell({});
  const mutes = cell({});
  const o = decodeNotifySettings({ default: { space: "", shown: "Use Server Default" }, fallback: "Only @mentions", mute: { shown: "Mute Channel" }, levels: [{ label: "All Messages", causes: ["in"] }, { label: "Only @mentions", causes: ["mention"] }, { label: "Nothing", causes: [] }] });
  const host = draw(() => notifySettings(o, { setting, mutes, now: () => 1_000_000, space: () => ({ id: "server", name: "pond" }), shown: () => ({ id: "general", name: "general" }), icon }).draw());
  host.querySelector<HTMLButtonElement>(".notify-settings-open")?.click();
  await settled();
  const channel = host.querySelector('[data-target="shown"]');
  const server = host.querySelector('[data-target="space"]');
  expect(channel?.querySelector(".notify-level[data-default]")?.textContent).toBe("Use Server DefaultOnly @mentions");
  expect(server?.querySelector(".notify-level[data-default]")).toBeNull();
  expect([...(server?.querySelectorAll<HTMLInputElement>("input") ?? [])].map((r) => r.checked)).toEqual([false, true, false]);
  server?.querySelectorAll<HTMLInputElement>("input")[0]?.click();
  await settled();
  expect(setting.get()).toEqual({ server: ["in"] });
  expect(channel?.querySelector(".notify-level-note")?.textContent).toBe("All Messages");
  expect(host.querySelectorAll(".notify-mute-open").length).toBe(1);
  [...host.querySelectorAll<HTMLButtonElement>(".notify-mute-duration")].find((b) => b.textContent === "For 1 Hour")?.click();
  await settled();
  expect(mutes.get()).toEqual({ general: 1_000_000 + 3_600_000 });
  expect(mutedAt(mutes.get(), "general", 1_000_001)).toBe(true);
  expect(mutedAt(mutes.get(), "general", 1_000_000 + 3_600_001)).toBe(false);
  expect(host.querySelector(".notify-settings-open")?.hasAttribute("data-muted")).toBe(true);
  host.querySelector<HTMLButtonElement>(".notify-unmute")?.click();
  await settled();
  expect(mutes.get()).toEqual({});
});

test("Forward searches places with their server's name, sends to several with a note, and says what it couldn't carry", async () => {
  const general = place("general", "place.channel", "general");
  const pets = place("pets", "place.channel", "pets");
  const server = place("server", "place.server", "pond", [general, pets]);
  const dm = place("dm", "place.chat", "");
  const source = message("src", "a heron", { props: { text: "a heron", attachments: [{ prop: "file:0", name: "heron.svg", type: "image/svg+xml", size: 3, alt: "" }, { prop: "file:1", name: "secret.txt", type: "text/plain", size: 3, alt: "" }], "file:0": { blob: "h0", type: "image/svg+xml" }, "file:1": { blob: "h1", type: "text/plain" } } });
  const acts: Action[] = [];
  const attached: [string, string, string][] = [];
  let made = 0;
  const o = decodeShareTo({ label: "Forward", heading: "Forward To", copy: ["text", "attachments"], relate: [], provenance: ["read@{into}"], note: "Add an optional message...", many: 2 });
  const host = draw(() =>
    shareTo(o, {
      changes: none,
      held: (kind) => Promise.resolve(kind === "place.channel" ? [general, pets] : kind === "place.chat" ? [dm] : kind === "place.server" ? [server] : []),
      thing: () => Promise.resolve(source),
      act: (a) => { acts.push(a); made++; return Promise.resolve({ ok: true, made: `made${String(made)}` }); },
      bytes: (_s, prop) => Promise.resolve(prop === "file:0" ? new Blob(["svg"], { type: "image/svg+xml" }) : null),
      attach: (scope, prop, b) => { attached.push([scope, prop, b.type]); return Promise.resolve({ ok: true }); },
      sharing: () => "src",
      open: () => undefined,
      close: () => undefined,
      here: () => general,
      placeName: (p) => (p.kind === "place.chat" ? "tomek" : `#${p.name ?? ""}`),
      pictureOf: (p) => (p.id === "server" ? "/icon/pond" : p.kind === "place.chat" ? "/avatar/tomek" : null),
      icon,
    }).draw(),
  );
  await settled();
  const names = () => [...host.querySelectorAll(".share-to-place-words")].map((p) => p.textContent);
  expect(names()).toEqual(["generalpond", "petspond", "tomek"]);
  // Each place by what it is shown by elsewhere: a channel by its server's icon, a conversation by the other person.
  expect([...host.querySelectorAll(".share-to-place img")].map((i) => i.getAttribute("src"))).toEqual(["/icon/pond", "/icon/pond", "/avatar/tomek"]);
  type(host.querySelector<HTMLInputElement>(".share-to-search input"), "pe");
  await settled();
  expect(names()).toEqual(["petspond"]);
  host.querySelector<HTMLInputElement>(".share-to-place input")?.click();
  type(host.querySelector<HTMLInputElement>(".share-to-search input"), "");
  await settled();
  [...host.querySelectorAll(".share-to-place")].find((p) => p.querySelector(".share-to-place-words")?.textContent === "tomek")?.querySelector("input")?.click();
  await settled();
  expect(host.querySelector<HTMLInputElement>('.share-to-place:not([data-chosen]) input')?.disabled).toBe(true);
  type(host.querySelector<HTMLInputElement>(".share-to-note"), "look");
  host.querySelector<HTMLFormElement>(".share-to-body")?.dispatchEvent(new DomEvent("submit", { bubbles: true, cancelable: true }));
  await settled();
  await settled();
  expect(acts.map((a) => (a.do === "make" ? `${a.kind} in ${String(a.in)}` : a.do))).toEqual(["message in pets", "provenance in made1", "message in pets", "message in dm", "provenance in made4", "message in dm"]);
  const copy = acts[0];
  expect(copy?.do === "make" ? copy.props : null).toEqual({ text: "a heron", attachments: [{ prop: "file:0", name: "heron.svg", type: "image/svg+xml", size: 3, alt: "" }] });
  expect(attached).toEqual([["made1", "file:0", "image/svg+xml"], ["made4", "file:0", "image/svg+xml"]]);
  const note = acts[2];
  expect(note?.do === "make" ? note.props.text : null).toBe("look");
  expect(host.querySelector(".share-to-done")?.textContent).toBe("Sent to #pets · pond and tomek. secret.txt couldn't go with it: you can't read it.");
});

test("sharing a source the sharer can't read makes nothing", async () => {
  const acts: Action[] = [];
  const out = await share(decodeShareTo({ copy: ["text", "image"] }), { act: (a) => { acts.push(a); return Promise.resolve({ ok: false, reason: "needs read" }); }, bytes: () => Promise.resolve(null), attach: () => Promise.resolve({ ok: true }) }, message("s", "x", { props: { text: "x", image: { blob: "b", type: "image/png" } } }), null, "into", "", "");
  expect(out).toEqual({ ok: false, reason: "needs read" });
  expect(acts[0]?.do === "make" ? acts[0].props : null).toEqual({ text: "x" });
});

test("pinning relates the place to the item and leaves a line; unpinning only unrelates; the list is newest pinned first", async () => {
  const acts: Action[] = [];
  const o = decodePins({});
  const act = (a: Action) => { acts.push(a); return Promise.resolve({ ok: true as const }); };
  await pin(o, { act }, "general", "m1", true);
  await pin(o, { act }, "general", "m1", false);
  expect(acts.map((a) => a.do)).toEqual(["relate", "make", "unrelate"]);
  expect(acts[1]).toMatchObject({ do: "make", kind: "notice", in: "general", props: { verb: "pinned" }, relations: [{ rel: "subject", to: "m1" }] });
  await pin(decodePins({ notice: "" }), { act }, "general", "m2", true);
  expect(acts.slice(3).map((a) => a.do)).toEqual(["relate"]);
  const shown = { ...place("general", "place.channel", "general"), relations: [{ rel: "pins", to: { id: "old", name: "" }, pinned: false }, { rel: "pins", to: { id: "new", name: "" }, pinned: false }] };
  expect(pinnedIn(shown)).toEqual(["new", "old"]);
  const entry = pinning(o, { act, shown: () => shown });
  expect(entry(message("new", "x"))?.label).toBe("Unpin Message");
  expect(entry(message("other", "x"))?.label).toBe("Pin Message");
  expect(entry({ ...message("n", ""), kind: "notice" })).toBeNull();

  const jumped: string[] = [];
  let opened = false;
  const made = pins(o, { changes: none, things: () => Promise.resolve([]), shown: () => shown, act, isOpen: () => opened, open: () => { opened = true; }, close: () => { opened = false; }, jump: (id) => { jumped.push(id); }, icon });
  const line = draw(() => made.item({ id: "n1", held: true, kind: "notice", at: 5000, owner: { id: "pri", name: "priya" }, typed: { kind: "other", of: "notice" }, props: { verb: "pinned" }, relations: [{ rel: "subject", to: { id: "new", name: "" }, pinned: false }] }, 0));
  expect(line.querySelector(".pin-notice-words")?.textContent).toBe("priya pinned a message to this channel. See all pinned messages.");
  const [toItem, toAll] = [...line.querySelectorAll<HTMLButtonElement>(".pin-notice-link")];
  toItem?.click();
  toAll?.click();
  expect(jumped).toEqual(["new"]);
  expect(opened).toBe(true);
  expect(draw(() => made.item(message("new", "x"), 0)).querySelector(".pin")).not.toBeNull();
  expect(draw(() => pins(decodePins({ mark: "" }), { changes: none, things: () => Promise.resolve([]), shown: () => shown, act, isOpen: () => false, open: () => undefined, close: () => undefined, jump: () => undefined, icon }).item(message("new", "x"), 0)).querySelector(".pin")).toBeNull();
});

test("the emoji page uploads a picture named from its file, renames, removes by hiding, and counts slots", async () => {
  expect(nameFromFile("Frog Dance!.png", [])).toBe("Frog_Dance");
  expect(nameFromFile("a.gif", [])).toBe("emojia");
  expect(nameFromFile("frog.png", ["frog", "frog_2"])).toBe("frog_3");
  const [custom, setCustom] = createSignal([{ id: "e1", name: "frogwave", src: "/e1", by: { id: "pri", name: "priya" } }]);
  const acts: Action[] = [];
  const n = { custom, space: () => "server", act: (a: Action) => { acts.push(a); return Promise.resolve({ ok: true as const, made: "e2" }); }, icon };
  const o = decodeEmoji({ most: 2, maxBytes: 10 });
  expect(await uploadEmoji(o, n, new File(["0123456789x"], "big.png", { type: "image/png" }))).toEqual({ ok: false, reason: "That picture is larger than 0 KB." });
  expect((await uploadEmoji(o, n, new File(["x"], "notes.txt", { type: "text/plain" }))).ok).toBe(false);
  expect(await uploadEmoji(o, n, new File(["png"], "heron wave.png", { type: "image/png" }))).toEqual({ ok: true, made: "e2" });
  expect(acts.map((a) => a.do)).toEqual(["make", "attach"]);
  expect(acts[0]).toMatchObject({ kind: "emoji", in: "server", props: { name: "heron_wave" } });
  expect(await renameEmoji(n, custom()[0] ?? { id: "", name: "", src: "" }, "frogwave")).toEqual({ ok: true });
  expect(acts.length).toBe(2);
  expect((await renameEmoji(n, custom()[0] ?? { id: "", name: "", src: "" }, "no spaces")).ok).toBe(false);
  expect(await renameEmoji(n, custom()[0] ?? { id: "", name: "", src: "" }, ":frog_wave:")).toEqual({ ok: true, made: "e2" });
  expect(acts[2]).toEqual({ do: "set", scope: "e1", prop: "name", value: "frog_wave" });
  const host = draw(emojiSettings(o, n));
  expect(host.querySelector(".emoji-slots")?.textContent).toBe("Emoji — 1 slots available");
  expect(host.querySelector(".emoji-by")?.textContent).toContain("priya");
  host.querySelector<HTMLButtonElement>(".emoji-remove")?.click();
  await settled();
  expect(acts.at(-1)).toEqual({ do: "relate", scope: "server", rel: "hides", to: "e1" });
  setCustom([...custom(), { id: "e2", name: "heron_wave", src: "/e2", by: { id: "pri", name: "priya" } }]);
  expect(host.querySelector<HTMLButtonElement>(".emoji-upload")?.disabled).toBe(true);
  expect((await uploadEmoji(o, n, new File(["png"], "third.png", { type: "image/png" }))).ok).toBe(false);
});

test("the invites page lists live invites with their inviter, uses and time left, revokes one, and pauses all for a while", async () => {
  expect(untilIn(1000 + 3 * 86_400_000 + 5 * 3_600_000, 1000)).toBe("3d 5h");
  expect(untilIn(1000 + 2 * 3_600_000 + 60_000 * 7, 1000)).toBe("2h 7m");
  const revoked: string[] = [];
  const acts: Action[] = [];
  const [paused, setPaused] = createSignal<number | null>(null);
  const host = draw(spaceInvitesSection(decodeSpaceInvites({}), {
    changes: none,
    invites: () => Promise.resolve({ ok: true as const, paused: paused(), invites: [{ id: "i1", by: { id: "pri", name: "priya" }, made: 0, expires: 7 * 86_400_000, uses: 0, maxUses: 1, state: "live" }, { id: "i2", by: null, made: 0, expires: 0, uses: 1, maxUses: 1, state: "used up" }] }),
    revoke: (_s, id) => { revoked.push(id); return Promise.resolve({ ok: true }); },
    act: (a) => { acts.push(a); if (a.do === "set") setPaused(typeof a.value === "number" ? a.value : null); return Promise.resolve({ ok: true }); },
    space: () => "server",
    now: () => 0,
    icon,
  }));
  await settled();
  expect([...host.querySelectorAll(".space-invite td")].map((r) => r.textContent)).toEqual(["P priya", "0 / 1", "7d 0h", ""]);
  host.querySelector<HTMLButtonElement>(".space-invite-revoke")?.click();
  await settled();
  expect(revoked).toEqual(["i1"]);
  host.querySelector<HTMLButtonElement>(".space-invites-pause")?.click();
  await settled();
  [...host.querySelectorAll<HTMLButtonElement>(".space-invites-pauses button")].find((b) => b.textContent === "For 1 hour")?.click();
  await settled();
  expect(acts).toEqual([{ do: "set", scope: "server", prop: "invitesPaused", value: 3_600_000 }]);
});

test("the audit log words entries by rules, merges a kick's revokes, lets a ban cover its kick, and filters", async () => {
  const being = (id: string) => ({ id, name: id });
  const space = { id: "server", name: "pond", kind: "place.server", space: true };
  const e = (verb: string, at: number, extra: Partial<AuditEntry> = {}): AuditEntry => ({ scope: space, verb, by: being("priya"), via: null, at, ...extra });
  const entries: AuditEntry[] = [
    e("revoke", 9000, { role: "read", principal: being("tomek"), deny: true }),
    e("revoke", 8999, { role: "read", principal: being("tomek") }),
    e("revoke", 8998, { role: "write", principal: being("tomek") }),
    e("revoke", 5001, { role: "read", principal: being("dae") }),
    e("revoke", 5000, { role: "write", principal: being("dae") }),
    e("set", 4000, { prop: "name", value: "pond people", from: "pond" }),
    e("relate", 3000, { scope: { id: "c", name: "general", kind: "place.channel", space: false }, rel: "pins", to: being("m1"), by: being("dae") }),
    e("set", 2000, { prop: "order", value: [] }),
  ];
  const o = decodeAuditLog({
    rules: [
      { action: "server-update", label: "Update Server", verb: "set", on: "space", prop: "name", text: "{by} updated the server name", detail: "Changed the name from {from} to {value}" },
      { action: "ban", label: "Ban Member", verb: "revoke", on: "space", deny: true, text: "{by} banned {target}", covers: ["kick"] },
      { action: "kick", label: "Kick Member", verb: "revoke", on: "space", role: ["read", "write"], deny: false, text: "{by} kicked {target}" },
      { action: "pin", label: "Pin Message", verb: "relate", on: "thing", kind: "place.channel", rel: "pins", text: "{by} pinned a message in #{scope}" },
    ],
  });
  const rows = rowsOf(o.rules, entries, o.merge);
  expect(rows.map((r) => words(r.rule.text, r.entry, o.roles).map((w) => w.text).join(""))).toEqual(["priya banned tomek", "priya kicked dae", "priya updated the server name", "dae pinned a message in #general"]);
  expect(words(o.rules[0]?.detail ?? "", rows[2]?.entry ?? entries[0] ?? e("x", 0), o.roles).map((w) => w.text).join("")).toBe("Changed the name from pond to pond people");
  expect(() => decodeAuditLog({ rules: [{ verb: "set" }] })).toThrow();

  const host = draw(auditLogSection(o, { changes: none, audit: () => Promise.resolve(entries), space: () => "server", icon }));
  await settled();
  expect(host.querySelectorAll(".audit-log-entry").length).toBe(4);
  expect(host.querySelector(".audit-log-entry strong")?.textContent).toBe("priya");
  const [byUser, byAction] = [...host.querySelectorAll("select")];
  expect([...(byUser?.querySelectorAll("option") ?? [])].map((x) => x.textContent)).toEqual(["All", "priya", "dae"]);
  type(byUser as unknown as HTMLInputElement, "dae", "change");
  await settled();
  expect([...host.querySelectorAll(".audit-log-entry")].map((x) => (x as HTMLElement).dataset.action)).toEqual(["pin"]);
  type(byUser as unknown as HTMLInputElement, "", "change");
  type(byAction as unknown as HTMLInputElement, "kick", "change");
  await settled();
  expect([...host.querySelectorAll(".audit-log-text")].map((x) => x.textContent)).toEqual(["priya kicked dae"]);
});
