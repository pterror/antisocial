/** The space's settings and the viewer's own, drawn against fakes of what each page needs: roles, invites, the audit log, pictures, and the archive. */
import { expect, test } from "bun:test";
import type { Made } from "../../ui/export.ts";
import type { Deed, Rule } from "../../ui/modules/audit-log.tsx";
import type { Invitation } from "../../ui/modules/space-invites.tsx";
import type { ShownRole } from "../../ui/modules/roles.tsx";
import { calls, draw, fill, icon, one, press, settled, texts, who } from "./draw.ts";

const { createSignal } = await import("solid-js");
const { spaceSettings, spaceSettingsOptions } = await import("../../ui/modules/space-settings.tsx");
const { RolesPage, rolesOptions } = await import("../../ui/modules/roles.tsx");
const { InvitesPage, spaceInvitesOptions, untilIn } = await import("../../ui/modules/space-invites.tsx");
const { AuditLogPage, auditLogOptions, entriesOf, wordsOf } = await import("../../ui/modules/audit-log.tsx");
const { PictureChooser } = await import("../../ui/picture.tsx");
const { gather, pathOf } = await import("../../ui/export.ts");
const { unzip } = await import("../../src/export.ts");

test("the settings list the overview only for who may change it, then the pages others bring; a name that's refused goes back", async () => {
  const [mayEdit, setMayEdit] = createSignal(true);
  const rename = calls<[string]>({ ok: false, reason: "No." });
  const describe = calls<[string]>();
  const host = draw(() => spaceSettings(spaceSettingsOptions.decode({}), {
    space: () => ({ id: "pond", name: "pond", about: "" }), picture: () => null, mayEdit, rename: rename.run, describe: describe.run, change: () => ({ save: calls<[Blob, unknown]>().run, remove: calls<[]>().run }), isOpen: () => true, close: () => undefined,
    sections: () => [{ label: "Roles", draw: () => <p class="brought">roles</p> }], icon,
  }).draw());
  expect(texts(host, ".settings-nav button")).toEqual(["Overview", "Roles"]);
  await fill(host, ".identity-field > input", "lake", "change");
  expect(rename.of).toEqual([["lake"]]);
  expect(one<HTMLInputElement>(host, ".identity-field > input").value).toBe("pond");
  expect(texts(host, "[data-failed]")).toEqual(["No."]);
  await fill(host, ".identity-field > input", "  ", "change");
  expect(rename.of.length).toBe(1);
  await fill(host, "textarea", "frogs", "change");
  expect(describe.of).toEqual([["frogs"]]);
  setMayEdit(false);
  await settled();
  expect(texts(host, ".settings-nav button")).toEqual(["Roles"]);
  expect(texts(host, ".brought")).toEqual(["roles"]);
});

test("a role that's made opens; its name, color and toggles are changed one by one; members are given and taken it; those not below the viewer aren't theirs to change", async () => {
  const mods: ShownRole = { id: "mods", name: "Mods", color: "#2fb38f", apart: true, mentionable: true, people: 1, below: false };
  const [roles, setRoles] = createSignal<readonly ShownRole[]>([mods]);
  const change = calls<[string, object]>();
  const give = calls<[string, string, boolean]>();
  const remove = calls<[string]>();
  const host = draw(() => <RolesPage o={rolesOptions.decode({})} n={{
    roles, holders: () => () => ["dae"], members: () => [who("dae"), who("tomek")], who, change: change.run, give: give.run, icon,
    create: (name) => { setRoles([mods, { id: "new", name, color: null, apart: false, mentionable: false, people: 1, below: true }]); return Promise.resolve({ ok: true, thing: "new" }); },
    remove: (id) => { setRoles([mods]); return remove.run(id); },
  }} />);
  expect(host.querySelector(".roles-edit")).toBeNull();
  await press(host, ".roles-create");
  expect(one(host, ".role-edit-title").textContent).toBe("Edit Role — new role");
  expect(texts(host, ".role-edit-pick")).toEqual(["new role"]);
  await fill(host, ".role-name-input", "Tadpoles", "change");
  await press(host, '.role-swatch[aria-label="#e6b422"]');
  await press(host, ".role-swatch[data-none]");
  await press(host, ".role-toggle input");
  expect(change.of).toEqual([["new", { name: "Tadpoles" }], ["new", { color: "#e6b422" }], ["new", { color: "" }], ["new", { apart: true }]]);
  await press(host, ".role-tab:nth-child(2)");
  await press(host, ".role-member-remove");
  await press(host, ".role-members-add");
  expect(texts(host, ".role-add-choice").map((t) => t.replace(/^T\s*/, ""))).toEqual(["tomek"]);
  await press(host, ".role-add-choice input");
  await press(host, ".role-add-done");
  expect(give.of).toEqual([["new", "dae", false], ["new", "tomek", true]]);
  await press(host, ".role-tab:nth-child(1)");
  await press(host, ".role-delete");
  expect(remove.of).toEqual([["new"]]);
  expect(texts(host, ".roles-row .role-name")).toEqual(["Mods"]);
});

test("invites show who made each, its uses and when it ends; each is ended by its code, and all are paused for a time", async () => {
  const now = 1_000_000;
  const list: Invitation[] = [{ code: "abc", by: "dae", until: now + 26 * 3_600_000, used: 1, most: 3 }, { code: "def", by: "priya", until: null, used: 4, most: null }];
  const [paused, setPaused] = createSignal<{ until: number | null } | undefined>(undefined);
  const end = calls<[string]>();
  const host = draw(() => <InvitesPage o={spaceInvitesOptions.decode({})} n={{ invites: () => ({ state: "ready", value: list }), who, end: end.run, paused, pause: (until) => { setPaused(until === undefined ? undefined : { until }); return Promise.resolve({ ok: true }); }, now: () => now, icon }} />);
  expect(texts(host, ".space-invite td:nth-child(2)")).toEqual(["1 / 3", "4"]);
  expect(texts(host, ".space-invite td:nth-child(3)")).toEqual(["1d 2h", "Never"]);
  await press(host, ".space-invite-revoke");
  expect(end.of).toEqual([["abc"]]);
  await press(host, ".space-invites-pause");
  await press(host, ".space-invites-pauses button", "For 6 hours");
  expect(paused()).toEqual({ until: now + 6 * 3_600_000 });
  expect(one(host, ".space-invites-paused").textContent).toStartWith("Invites are paused until");
  await press(host, ".space-invites-pause", "Resume Invites");
  expect(paused()).toBeUndefined();
  expect([untilIn(59_000, 0), untilIn(4 * 3_600_000 + 60_000, 0), untilIn(0, 5)]).toEqual(["0m", "4h 1m", "0m"]);
});

const RULES: Rule[] = [
  { action: "server", label: "Update Server", did: ["renamed"], on: "space", text: "{by} updated the server", detail: "Its name was {why}" },
  { action: "role", label: "Create Role", did: ["made a role"], text: "{by} created the role {thing}" },
  { action: "pin", label: "Pin", did: ["pinned"], on: "channel", text: "{by} pinned a message in #{channel}" },
];
const deed = (id: string, more: Partial<Deed> = {}): Deed => ({ id, at: Number(id) * 1000, by: who("priya"), did: "renamed", thing: "pond", name: "pond", own: false, on: "space", channel: "", why: "", other: "", ...more });

test("a deed is worded by the first rule that fits it, those none fits are left out, and a run of one is one", () => {
  const deeds = [deed("9"), deed("8"), deed("7", { on: "thing", thing: "general" }), deed("2"), deed("1", { did: "removed" })];
  expect(entriesOf(RULES, deeds, 5000).map((e) => e.deed.id)).toEqual(["9", "2"]);
  expect(wordsOf("{by} made {thing}", deed("1", { name: "" })).map((w) => w.text).join("")).toBe("priya made (deleted)");
});

test("what's gone is told apart by the deed, and a rule about others' things leaves out one's own", () => {
  const removed = RULES.concat({ action: "remove", label: "Remove", did: ["removed"], others: true, text: "{by} removed {thing}" });
  const gone = (id: string, own: boolean) => deed(id, { did: "removed", thing: null, name: "", own });
  expect(entriesOf(removed, [gone("9", false), gone("8", false), gone("7", true)], 5000).map((e) => e.deed.id)).toEqual(["9", "8"]);
});

test("the audit log is filtered by who and by what", async () => {
  const deeds = [deed("30", { why: "lake" }), deed("20", { by: who("dae"), did: "made a role", on: "thing", thing: "r", name: "Mods" }), deed("10", { did: "pinned", on: "channel", thing: "m", channel: "general" })];
  const host = draw(() => <AuditLogPage o={auditLogOptions.decode({ rules: RULES.map((r) => ({ ...r })) })} n={{ deeds: () => ({ state: "ready", value: deeds }) }} />);
  expect(texts(host, ".audit-log-text")).toEqual(["priya updated the server", "dae created the role Mods", "priya pinned a message in #general"]);
  expect(texts(host, ".audit-log-detail")).toEqual(["Its name was lake"]);
  await fill(host, "select", "dae", "change");
  expect(texts(host, ".audit-log-text")).toEqual(["dae created the role Mods"]);
  await fill(host, "select", "", "change");
  await fill(host, ".audit-log-filter:last-child select", "pin", "change");
  expect(texts(host, ".audit-log-text")).toEqual(["priya pinned a message in #general"]);
});

test("a chosen picture is sent with its progress and failure in place, and tried again; what isn't a picture is refused", async () => {
  let finish: (r: { ok: true } | { ok: false; reason: string }) => void = () => undefined;
  const sent: string[] = [];
  const host = draw(() => (
    <PictureChooser label="Change avatar" prop="avatar" aspect={null} remove={null} icon={icon} save={(p, progress) => { sent.push(p.type); progress(3, 10); return new Promise((r) => { finish = r; }); }}>
      <b />
    </PictureChooser>
  ));
  const choose = async (type: string) => {
    const input = one<HTMLInputElement>(host, "input");
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], "x", { type })] });
    await fill(host, "input", "", "change");
  };
  await choose("text/plain");
  expect(one(host, "[data-failed]").textContent).toStartWith("That isn't a picture.");
  expect(host.querySelector(".picture-retry")).toBeNull();
  await choose("image/png");
  expect(one<HTMLProgressElement>(host, "progress").getAttribute("aria-label")).toBe("Uploading avatar");
  finish({ ok: false, reason: "It broke." });
  await settled();
  expect(one(host, "[data-failed]").textContent).toContain("It broke.");
  await press(host, ".picture-retry");
  finish({ ok: true });
  await settled();
  expect(sent).toEqual(["image/png", "image/png"]);
  expect(host.querySelector("[data-failed], progress")).toBeNull();
});

test("an archive holds all that was made, page after page, what else is theirs, and the files that are there", async () => {
  const made: Made[] = [
    { thing: "a", item: { author: "me", made_at: "", is: { said: { body: "hi" } } } },
    { thing: "b", item: { author: "me", made_at: "", is: { media: { type: "image/png" }, named: { name: "../heron.png" } } } },
    { thing: "c", item: { author: "me", made_at: "", is: { media: { type: "image/png" } } } },
  ];
  const looked: number[] = [];
  const { bytes, things, attached } = await gather({
    me: () => ({ id: "me", name: "priya" }),
    made: (after) => { const from = after === null ? 0 : made.findIndex((m) => m.thing === after) + 1; return Promise.resolve(made.slice(from, from + 2)); },
    mine: (of) => Promise.resolve(of === "follow" ? [{ place: "x" }] : []),
    file: (thing) => Promise.resolve(thing === "b" ? new Uint8Array([1, 2]) : null),
  }, (n) => { looked.push(n); });
  expect([things, attached, looked]).toEqual([3, 1, [2, 3]]);
  const files = unzip(bytes);
  expect(files.map((f) => f.path)).toEqual(["README.md", "data/things.json", "data/mine/follow.json", "files/b/.._heron.png"]);
  expect(pathOf({ thing: "c", item: { author: "me", made_at: "", is: { media: { type: "image/png" }, named: { name: ".." } } } })).toBe("files/c/file.png");
});
