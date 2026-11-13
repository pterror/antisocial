/**
 * The UI: a view through one device at a time. It renders what the device's replica holds and sends
 * actions to it; it keeps no world state of its own beyond what it last fetched.
 */
import type { Action, Outcome } from "../src/actions.ts";
import type { Here, Named, Thing } from "../src/views.ts";
import { make, say } from "../src/inputs.ts";

interface DirectoryEntry {
  id: string;
  name: string;
  knownTo: string[];
}

interface Devices {
  devices: Here[];
  directory: DirectoryEntry[];
}

const ui = {
  device: "",
  as: "",
  open: null as string | null,
  status: "",
};
let events: EventSource | null = null;

type Child = Node | string | null | undefined | false;

function h(tag: string, attrs: Record<string, string | ((e: Event) => void)> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === "function") el.addEventListener(k, v);
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path);
  const body = (await res.json()) as T | { error: string };
  if (!res.ok) throw new Error((body as { error: string }).error);
  return body as T;
}

const q = (): string => `device=${encodeURIComponent(ui.device)}&as=${encodeURIComponent(ui.as)}`;

async function act(action: Action): Promise<Outcome> {
  const res = await fetch(`/api/act?${q()}`, { method: "POST", body: JSON.stringify(action) });
  const body = (await res.json()) as Outcome | { error: string };
  const out: Outcome = "error" in body ? { ok: false, reason: body.error } : body;
  ui.status = out.ok ? `${action.do}: done` : `${action.do} refused: ${out.reason}`;
  if (out.ok && action.do === "make" && out.made !== undefined) ui.open = out.made;
  await render();
  return out;
}

function listen(): void {
  events?.close();
  events = new EventSource(`/api/events?device=${encodeURIComponent(ui.device)}`);
  let queued = false;
  events.onmessage = () => {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      void render();
    }, 50);
  };
}

// --- Rendering things -------------------------------------------------------------------------------

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function link(n: Named): HTMLElement {
  return h("a", { href: "#", click: (e) => { e.preventDefault(); ui.open = n.id; void render(); } }, n.name);
}

/** One renderer for any thing: its kind picks how its props read, its contents render the same way. */
function thing(t: Thing, depth: number): HTMLElement {
  if (!t.held) {
    return h("div", { class: "thing closed" }, "something you can't open here ", h("button", { click: () => void act({ do: "fetch", scope: t.id }) }, "try to fetch it"));
  }
  const props = t.props ?? {};
  const body: Child[] = [];
  switch (t.kind) {
    case "message":
      body.push(h("p", { class: "text" }, str(props.text)));
      break;
    case "page":
      body.push(pageBody(t, str(props.body)));
      break;
    case "game.tictactoe":
      body.push(game(t));
      break;
    case "list":
      body.push(list(t));
      break;
    case "being":
      if (t.linkedTo && t.linkedTo.length > 0) body.push(h("p", {}, "you can see this is also: ", ...t.linkedTo.map(link)));
      if (t.invitations && t.invitations.length > 0) body.push(h("p", {}, "invited to: ", ...t.invitations.map(link)));
      break;
    default:
      break;
  }
  const contents = (t.contains ?? []).map((c) => thing(c, depth + 1));
  return h(
    "div",
    { class: `thing kind-${(t.kind ?? "").replace(/\W/g, "-")}` },
    h("div", { class: "head" }, link({ id: t.id, name: t.name ?? t.id }), h("span", { class: "meta" }, ` ${t.kind ?? ""} · by ${t.owner?.name ?? "?"}`)),
    ...body,
    contents.length > 0 ? h("div", { class: "contents" }, ...contents) : null,
  );
}

function pageBody(t: Thing, text: string): HTMLElement {
  const area = h("textarea", { rows: "4" }) as HTMLTextAreaElement;
  area.value = text;
  return h(
    "div",
    {},
    h("p", { class: "page-text" }, text),
    h("details", {}, h("summary", {}, "edit text"), area, h("button", {
      click: () => {
        // Send the change as one splice of the common prefix and suffix, so concurrent edits elsewhere survive.
        const next = area.value;
        let start = 0;
        while (start < text.length && start < next.length && text[start] === next[start]) start++;
        let end = 0;
        while (end < text.length - start && end < next.length - start && text[text.length - 1 - end] === next[next.length - 1 - end]) end++;
        void act({ do: "edit", scope: t.id, prop: "body", index: start, deleteCount: text.length - start - end, insert: next.slice(start, next.length - end) });
      },
    }, "save")),
  );
}

function game(t: Thing): HTMLElement {
  const props = t.props ?? {};
  const cells = str(props.cells).padEnd(9, " ");
  const grid = h("div", { class: "grid" }, ...Array.from({ length: 9 }, (_, i) => cells.charAt(i)).map((c, i) => h("button", { class: "cell", click: () => void act({ do: "verb", scope: t.id, verb: "move", args: { cell: i } }) }, c.trim() || "·")));
  const winner = str(props.winner);
  return h(
    "div",
    {},
    grid,
    h("p", { class: "meta" }, winner ? `winner: ${winner}` : `turn: ${str(props.turn)}`),
    h("button", { click: () => void act({ do: "verb", scope: t.id, verb: "join", args: { side: "x" } }) }, "join as x"),
    h("button", { click: () => void act({ do: "verb", scope: t.id, verb: "join", args: { side: "o" } }) }, "join as o"),
  );
}

function list(t: Thing): HTMLElement {
  const doc = t.props?.doc;
  const items = typeof doc === "object" && doc !== null && !Array.isArray(doc) && Array.isArray(doc.items) ? doc.items : [];
  const title = h("input", { placeholder: "title" }) as HTMLInputElement;
  const where = h("input", { placeholder: "link (any service)" }) as HTMLInputElement;
  return h(
    "div",
    {},
    h("ol", {}, ...items.map((it) => {
      const o = typeof it === "object" && it !== null && !Array.isArray(it) ? it : {};
      return h("li", {}, str(o.title), " ", h("span", { class: "meta" }, str(o.where)));
    })),
    title,
    where,
    h("button", { click: () => void act({ do: "change", scope: t.id, prop: "doc", changes: [{ list: "items", push: { title: title.value, where: where.value } }] }) }, "add"),
  );
}

// --- The inspector and the actions that work on anything ------------------------------------------

function inspector(t: Thing, held: Named[]): HTMLElement {
  const into = h("select", {}, ...held.filter((n) => n.id !== t.id).map((n) => h("option", { value: n.id }, n.name))) as HTMLSelectElement;
  const principal = h("input", { placeholder: "being id, *, read@<id>…" }) as HTMLInputElement;
  const role = h("select", {}, ...["read", "write", "admin", "authority", "delegate"].map((r) => h("option", { value: r }, r))) as HTMLSelectElement;
  const post = h("input", { placeholder: "say something here" }) as HTMLInputElement;
  const embed = h("select", {}, h("option", { value: "" }, "(nothing embedded)"), ...held.filter((n) => n.id !== t.id).map((n) => h("option", { value: n.id }, n.name))) as HTMLSelectElement;
  return h(
    "div",
    { class: "inspector" },
    h("h3", {}, "anything you can do to anything"),
    h("div", { class: "row" }, post, embed, h("button", { click: () => void act(say(t.id, post.value, { openTo: t.id, relations: embed.value ? [{ rel: "contains", to: embed.value }] : [] })) }, "post into this")),
    h("div", { class: "row" }, "put this into ", into, h("button", { click: () => void act({ do: "relate", scope: into.value, rel: "contains", to: t.id }) }, "put"), h("button", { click: () => void act({ do: "unrelate", scope: into.value, rel: "contains", to: t.id }) }, "take out")),
    h("div", { class: "row" }, "give ", principal, role, h("button", { click: () => void act({ do: "grant", scope: t.id, principal: principal.value, role: role.value, until: null }) }, "grant"), h("button", { click: () => void act({ do: "revoke", scope: t.id, principal: principal.value, role: role.value, deny: false }) }, "revoke")),
    h("h3", {}, "what's true of it"),
    h("pre", {}, JSON.stringify(t.props, null, 1)),
    h("h3", {}, "who may do what"),
    h("ul", {}, ...(t.roles ?? []).map((r) => h("li", {}, `${r.principal.name}: ${r.roles.join(", ")}`))),
    h("h3", {}, "relations"),
    h("ul", {}, ...(t.relations ?? []).map((r) => h("li", {}, `${r.rel} `, link(r.to), r.pinned ? " (pinned)" : ""))),
    h("h3", {}, "what happened"),
    h("ol", { class: "history" }, ...(t.history ?? []).map((e) => h("li", {}, `${new Date(e.at).toLocaleTimeString()} ${e.by}: ${e.verb}`))),
    (t.rejected ?? []).length > 0 ? h("div", {}, h("h3", {}, "refused"), h("ul", {}, ...(t.rejected ?? []).map((r) => h("li", {}, r.reason)))) : null,
    h("p", { class: "meta" }, `id ${t.id}`),
  );
}

function maker(): HTMLElement {
  const kind = h("select", {}, ...["place.chat", "page", "game.tictactoe", "list", "note"].map((k) => h("option", { value: k }, k))) as HTMLSelectElement;
  const name = h("input", { placeholder: "name" }) as HTMLInputElement;
  const readers = h("input", { placeholder: "readers: ids, * or read@<id>, comma separated" }) as HTMLInputElement;
  const split = (s: string): string[] => s.split(",").map((x) => x.trim()).filter((x) => x !== "");
  return h("div", { class: "maker" }, h("h3", {}, "make a thing"), kind, name, readers, h("button", { click: () => void act(make(kind.value, { name: name.value, readers: split(readers.value) })) }, "make"));
}

// --- The page --------------------------------------------------------------------------------------

async function render(): Promise<void> {
  const root = document.getElementById("app");
  if (!root) return;
  let data: Devices;
  try {
    data = await get<Devices>("/api/devices");
  } catch (e) {
    root.replaceChildren(h("p", { class: "status" }, `can't reach the prototype: ${e instanceof Error ? e.message : String(e)}`));
    return;
  }
  const current = data.devices.find((d) => d.device === ui.device) ?? data.devices[0];
  if (!current) return;
  if (ui.device !== current.device) {
    ui.device = current.device;
    ui.open = null;
    listen();
  }
  if (!current.beings.some((b) => b.id === ui.as)) ui.as = current.beings[0]?.id ?? "";

  const deviceSel = h("select", { change: (e) => { ui.device = (e.target as HTMLSelectElement).value; ui.open = null; listen(); void render(); } }, ...data.devices.map((d) => h("option", { value: d.device, ...(d.device === ui.device ? { selected: "" } : {}) }, d.device)));
  const asSel = h("select", { change: (e) => { ui.as = (e.target as HTMLSelectElement).value; void render(); } }, ...current.beings.map((b) => h("option", { value: b.id, ...(b.id === ui.as ? { selected: "" } : {}) }, b.name)));
  const heldNamed = current.held.flatMap((g) => g.things);

  const side = h(
    "nav",
    {},
    h("h3", {}, "held on this device"),
    ...current.held.map((g) => h("div", { class: "group" }, h("div", { class: "meta" }, g.kind), h("ul", {}, ...g.things.map((n) => h("li", {}, link(n)))))),
    h("h3", {}, "ids you were given"),
    h("ul", {}, ...data.directory.filter((e) => e.knownTo.includes(ui.device)).map((e) => h("li", {}, link({ id: e.id, name: e.name }), " ", h("button", { click: () => void act({ do: "fetch", scope: e.id }) }, "fetch")))),
    h("h3", {}, "meet directly"),
    ...data.devices.filter((d) => d.device !== ui.device).map((d) => h("button", {
      click: () => {
        void fetch(`/api/meet?device=${encodeURIComponent(ui.device)}&with=${encodeURIComponent(d.device)}`, { method: "POST" }).then(async (r) => {
          const body = (await r.json()) as { moved?: number; error?: string };
          ui.status = body.error ?? `met ${d.device} without the relay: ${String(body.moved ?? 0)} ops moved`;
          await render();
        });
      },
    }, d.device)),
    maker(),
  );

  let main: HTMLElement;
  if (ui.open === null) {
    main = h("p", { class: "meta" }, "open something on the left.");
  } else {
    try {
      const t = await get<Thing>(`/api/view?device=${encodeURIComponent(ui.device)}&as=${encodeURIComponent(ui.as)}&scope=${encodeURIComponent(ui.open)}`);
      main = h("div", {}, thing(t, 0), t.held ? inspector(t, heldNamed) : null);
    } catch (e) {
      main = h("p", { class: "status" }, e instanceof Error ? e.message : String(e));
    }
  }

  root.replaceChildren(
    h("header", {}, h("strong", {}, "antisocial"), " looking through ", deviceSel, " as ", asSel, h("span", { class: "status" }, ui.status)),
    h("div", { class: "layout" }, side, h("main", {}, main)),
  );
}

void render();
