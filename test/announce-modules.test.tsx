/**
 * Publish and Follow drawn against fakes of the shapes they declare: Publish only in a place that
 * names its followers, for the item's author, asking first; Follow offering the channels the viewer
 * manages, granting whoever the place grants `broadcast` before recording the follow, and undoing
 * both on Unfollow; the count for those who manage the place. And the export panel, gathering through
 * the API it's handed and offering the zip.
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
const { publish, decodePublish } = await import("../public/space/modules/publish.tsx");
const { follow, decodeFollow, manages, holdersOf } = await import("../public/space/modules/follow.tsx");
const { ExportPanel, decodeExportData } = await import("../public/space/modules/export-data.tsx");
const { unzip } = await import("../src/export.ts");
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
const place = (id: string, name: string, extra: Partial<Thing> = {}, followers?: string): Thing => ({ id, held: true, kind: "place.channel", name, typed: { kind: "place", place: "place.channel", name, topic: "", columns: [], look: { composition: null, style: "" } }, ...(followers === undefined ? {} : { props: { followers } }), ...extra });
const message = (id: string, owner: string): Thing => ({ id, held: true, kind: "message", owner: { id: owner, name: owner }, typed: { kind: "message", text: "hi", title: null, image: null, attachments: [], published: null, replyTo: null } });
const role = (principal: string, roles: string[]) => ({ principal: { id: principal, name: principal }, roles });

test("Publish shows only in a followable place, for the author, asks first, and then relates the place to the item", async () => {
  const acted: Action[] = [];
  const asked: string[] = [];
  const [shown, setShown] = createSignal<Thing | null>(place("plain", "general"));
  const made = publish(decodePublish({}), { shown, me: () => "priya", act: (a) => { acted.push(a); return Promise.resolve({ ok: true }); }, confirm: (q) => { asked.push(q.title); return Promise.resolve(true); }, icon });
  const host = draw(() => (
    <>
      {made.item(message("m1", "priya"), 0)}
      {made.item(message("m2", "tomek"), 0)}
    </>
  ));
  expect(host.querySelectorAll(".publish").length).toBe(0);
  setShown(place("news", "announcements", { relations: [] }, "f1"));
  expect(host.querySelectorAll(".publish-button").length).toBe(1);
  host.querySelector<HTMLButtonElement>(".publish-button")?.click();
  await settled();
  expect(asked).toEqual(["Publish message?"]);
  expect(acted).toEqual([{ do: "relate", scope: "news", rel: "publishes", to: "m1" }]);
  setShown(place("news", "announcements", { relations: [{ rel: "publishes", to: { id: "m1", name: "hi" }, pinned: false }] }, "f1"));
  expect(host.querySelector(".publish-done")?.textContent).toContain("Published");
  expect(host.querySelectorAll(".publish-button").length).toBe(0);
});

test("who manages a place, and who a place grants a role", () => {
  const server = place("s", "pond", { kind: "place.server", roles: [role("dae", ["mod", "read"])] });
  const channel = place("c", "general", { roles: [role("mod@s", ["admin"]), role("priya", ["admin", "read"])] });
  expect(manages("priya", channel, server)).toBe(true);
  expect(manages("dae", channel, server)).toBe(true);
  expect(manages("tomek", channel, server)).toBe(false);
  expect(holdersOf(place("n", "news", { roles: [role("bot", ["broadcast", "read"]), role("read@s", ["read"]), role("*", ["broadcast"])] }), "broadcast")).toEqual(["bot"]);
});

test("Follow grants the place's broadcaster on the chosen channel before recording the follow; Unfollow undoes both", async () => {
  const acted: Action[] = [];
  const source = place("news", "announcements", { roles: [role("bot", ["broadcast", "read"]), role("priya", ["admin"])] }, "f1");
  const club: Thing = { id: "club", held: true, kind: "place.server", name: "club", roles: [role("dae", ["admin", "read", "write"])], contains: [{ id: "pn", held: true, kind: "place.channel", name: "pond-news" }, { id: "gen", held: true, kind: "place.channel", name: "general" }] };
  const channels: Record<string, Thing> = { pn: place("pn", "pond-news", { roles: [role("dae", ["admin"])] }), gen: place("gen", "general", { roles: [role("tomek", ["admin"])] }) };
  const [records, setRecords] = createSignal<Thing[]>([]);
  const [open, setOpen] = createSignal(true);
  const listeners = new Set<() => void>();
  const made = follow(decodeFollow({ readers: ["admin@{source}"] }), {
    changes: (l) => { listeners.add(l); return () => listeners.delete(l); },
    held: () => Promise.resolve([club]),
    things: (ids) => Promise.resolve(ids.map((i) => channels[i] ?? { id: i, held: false })),
    items: () => Promise.resolve(records()),
    act: (a) => { acted.push(a); return Promise.resolve({ ok: true }); },
    me: () => "dae",
    shown: () => source,
    space: () => null,
    isOpen: open,
    open: () => setOpen(true),
    close: () => setOpen(false),
    icon,
  });
  const host = draw(() => made.draw());
  await settled();
  const [spaceSelect, placeSelect] = [...host.querySelectorAll("select")];
  if (spaceSelect === undefined || placeSelect === undefined) throw new Error("no selects");
  spaceSelect.value = "club";
  spaceSelect.dispatchEvent(new DomEvent("change", { bubbles: true }));
  await settled();
  expect([...placeSelect.options].map((o) => o.textContent)).toEqual(["Select a channel", "#pond-news"]);
  placeSelect.value = "pn";
  placeSelect.dispatchEvent(new DomEvent("change", { bubbles: true }));
  host.querySelector<HTMLButtonElement>(".follow-body .primary")?.click();
  await settled();
  expect(acted).toEqual([
    { do: "grant", scope: "pn", principal: "bot", role: "read", until: null },
    { do: "grant", scope: "pn", principal: "bot", role: "write", until: null },
    // Read by the source's managers and its posters only, not by whoever reads the followers container.
    { do: "make", kind: "follow", in: "f1", props: {}, relations: [{ rel: "into", to: "pn" }], readers: ["admin@news", "broadcast@news"], writers: [], admins: [], until: null, containerReads: false },
  ]);
  expect(host.querySelector(".follow-done")?.textContent).toContain("#pond-news");
  // dae isn't a manager of the source, so no count.
  expect(host.querySelector(".follow-count")).toBeNull();

  acted.length = 0;
  setRecords([{ id: "r1", held: true, kind: "follow", owner: { id: "dae", name: "dae" }, relations: [{ rel: "into", to: { id: "pn", name: "pond-news" }, pinned: false }] }]);
  for (const l of listeners) l();
  await settled();
  expect(host.querySelector(".follow-mine-name")?.textContent).toBe("#pond-news · club");
  host.querySelector<HTMLButtonElement>(".follow-stop")?.click();
  await settled();
  expect(acted).toEqual([
    { do: "unrelate", scope: "r1", rel: "into", to: "pn" },
    { do: "revoke", scope: "pn", principal: "bot", role: "read", deny: false },
    { do: "revoke", scope: "pn", principal: "bot", role: "write", deny: false },
  ]);
});

test("the export panel gathers what the viewer made through the API it's handed and offers a zip to save", async () => {
  const mine = { ...message("m1", "dae"), props: { text: "hi" }, at: 5 };
  const theirs = { ...message("m2", "tomek"), props: { text: "not dae's" } };
  const posts: Thing = { id: "posts", held: true, kind: "posts", owner: { id: "dae", name: "dae" }, contains: [mine, theirs] };
  const all: Record<string, Thing> = { dae: { id: "dae", held: true, kind: "being", name: "dae", owner: { id: "dae", name: "dae" } }, posts, m1: mine, m2: theirs };
  const saved: { bytes: Uint8Array | null } = { bytes: null };
  const created = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (b: Blob) => { void b.arrayBuffer().then((x) => { saved.bytes = new Uint8Array(x); }); return created(b); };
  const host = draw(() => (
    <ExportPanel
      o={decodeExportData({})}
      n={{ api: { things: (ids) => Promise.resolve(ids.map((i) => all[i] ?? { id: i, held: false })), items: () => Promise.resolve([]), held: (kind) => Promise.resolve(kind === "posts" ? [posts] : []), blob: () => Promise.resolve(null) }, me: () => ({ id: "dae", name: "dae ✏️" }), icon }}
    />
  ));
  host.querySelector<HTMLButtonElement>(".export-data-request")?.click();
  for (let i = 0; i < 5; i++) await settled();
  expect(host.querySelector<HTMLAnchorElement>(".export-data-download")?.download).toMatch(/^dae-\d{4}-\d{2}-\d{2}\.zip$/);
  if (saved.bytes === null) throw new Error("no archive made");
  const files = unzip(saved.bytes);
  const things = JSON.parse(new TextDecoder().decode(files.find((f) => f.path === "data/things.json")?.bytes)) as { id: string }[];
  expect(things.map((t) => t.id).sort()).toEqual(["dae", "m1", "posts"]);
});
