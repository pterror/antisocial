/**
 * A space's named roles, as Discord's Server Settings → Roles has them. A role is two parts:
 *
 * - the core's role on the space, by a key (`role` prop; an opaque word, never the role's name), which
 *   members hold through the core's grants and lose through its revokes, so the core decides who may
 *   give it (an admin of the space) and what holding it lets one do (grants to `<key>@<space>`);
 * - how it's shown: a thing of the options' `kind` born in the space, so its readers have it, with its
 *   name, colour, whether its members are listed apart, whether anyone may mention it, and its place
 *   in the list. Only its admins write it (`admin@<space>`), and a role thing counts only when its maker
 *   holds `admin` there, so a writer of the space can't dress a role up as another.
 *
 * What a role may do, per prop or per channel, isn't here: that needs rights per prop and overwrites
 * (PPR, OVR), and an order over roles for who may manage whom (HIER); none is offered or imitated.
 *
 * Deleting a role takes it from every holder and the space hides its thing (`hides`): the core deletes
 * nothing (AG-5).
 */
import { createMemo, createSignal, For, Match, Show, Switch, type JSX } from "solid-js";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { make } from "../../../src/inputs.ts";
import { beingsIn, type Thing } from "../../things.ts";
import { Avatar } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { Failed, saveField, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";

export const rolesOptions = options({
  kind: opt.text("role"),
  title: opt.text("Roles"),
  intro: opt.text("Use roles to group your server members."),
  /** The colours offered for a role, in the order shown; a role may also have none. */
  colours: opt.texts(["#2fb38f", "#3fbf5f", "#3d8fd9", "#8f5fcf", "#d94f8a", "#e6b422", "#e2803a", "#d9534f", "#98a3a8", "#5f7380", "#1f7a62", "#2a8040", "#2a5f99", "#5f3d8a", "#9c2d5f", "#a87a12", "#a35a1f", "#8f302c", "#6f7a80", "#3f4f59"]),
  create: opt.text("Create Role"),
  /** What a new role is called until it's renamed. */
  unnamed: opt.text("new role"),
  hoist: opt.text("Display role members separately from online members"),
  mentionable: opt.text("Allow anyone to @mention this role"),
  colourNote: opt.text("Members use the colour of the highest role they have on the roles list."),
});

export type RolesOptions = ReturnType<typeof rolesOptions.decode>;
export const decodeRoles = (o: Obj): RolesOptions => rolesOptions.decode(o);

/** A role as its thing shows it. `key` is the core's role name members hold on the space. */
export interface Role {
  id: string;
  key: string;
  name: string;
  /** `#rrggbb`, or null for none. */
  colour: string | null;
  hoist: boolean;
  mentionable: boolean;
  /** Higher is listed first; the highest coloured role a member holds colours their name. */
  position: number;
}

const COLOUR = /^#[0-9a-f]{6}$/i;
/** The words a role key is made of, so `@<key>` is one mention word and never a handle anyone types. */
const KEY = /^[a-z][a-z0-9]{2,31}$/;

/** The role a space's item is, when it is one of `kind` and its maker is an admin of the space (or made it). */
export function roleOf(t: Thing, kind: string, space: Thing): Role | null {
  const p = t.props;
  if (t.kind !== kind || p === undefined || typeof p.name !== "string") return null;
  const maker = t.owner?.id;
  if (maker === undefined || !(maker === space.owner?.id || beingsIn(space).some((b) => b.id === maker && b.roles.includes("admin")))) return null;
  const key = typeof p.role === "string" && KEY.test(p.role) ? p.role : null;
  if (key === null || key === "admin" || key === "read" || key === "write") return null;
  return {
    id: t.id,
    key,
    name: p.name,
    colour: typeof p.colour === "string" && COLOUR.test(p.colour) ? p.colour : null,
    hoist: p.hoist === true,
    mentionable: p.mentionable === true,
    position: typeof p.position === "number" ? p.position : 0,
  };
}

/** The space's roles among its items, highest first; where two things show one key, the higher. */
export function rolesIn(items: readonly Thing[], kind: string, space: Thing): Role[] {
  const all = items.flatMap((t) => {
    const r = roleOf(t, kind, space);
    return r === null ? [] : [r];
  }).sort((a, b) => b.position - a.position || a.id.localeCompare(b.id));
  return all.filter((r, i) => all.findIndex((x) => x.key === r.key) === i);
}

/** The colour a member's name takes: that of the highest coloured role they hold. */
export function colourFor(roles: readonly Role[], held: readonly string[]): string | null {
  return roles.find((r) => r.colour !== null && held.includes(r.key))?.colour ?? null;
}

/** A new role's key: random, so two roles never share one, and a word mentions can carry. */
export function newKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `r${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Making a role: its thing in the space, read by the space's readers, written by its admins. */
export function makeRole(o: RolesOptions, space: string, fields: { name: string; position: number; key?: string; colour?: string | null; hoist?: boolean; mentionable?: boolean }): Action {
  const props: Record<string, Json> = { name: fields.name, role: fields.key ?? newKey(), position: fields.position, colour: fields.colour ?? null, hoist: fields.hoist ?? false, mentionable: fields.mentionable ?? false };
  return make(o.kind, { in: space, props, readers: [`read@${space}`], writers: [`admin@${space}`] });
}

export interface RolesNeeds {
  /** The space's roles, highest first. */
  roles: () => readonly Role[];
  space: () => Thing;
  act: (action: Action) => Promise<Outcome>;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  /** The name the space shows a person by. */
  nameOf: (who: { id: string; name: string }) => string;
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** In the layout the module draws nothing of its own: the settings draw its page, and names and mentions take its colours through the wiring. */
export function roles() {
  return {};
}

/** The space's Roles page, as its settings draw it. */
export function rolesSection(o: RolesOptions, n: RolesNeeds): () => JSX.Element {
  return () => <RolesPage o={o} n={n} />;
}

/** Who's a member: someone holding the space's read, write or admin; a named role alone (kept after a kick) isn't membership. */
const members = (space: Thing) => beingsIn(space).filter((b) => !b.name.includes("(not here)") && b.roles.some((r) => r === "read" || r === "write" || r === "admin"));

function RolesPage(props: { o: RolesOptions; n: RolesNeeds }) {
  const { o, n } = props;
  const [editing, setEditing] = createSignal<string | null>(null);
  const [search, setSearch] = createSignal("");
  const making = useFailure();
  const holders = (key: string) => members(n.space()).filter((b) => b.roles.includes(key));
  const shown = () => n.roles().filter((r) => r.name.toLowerCase().includes(search().trim().toLowerCase()));
  const create = async () => {
    const top = Math.max(0, ...n.roles().map((r) => r.position)) + 1;
    const out = await making.attempt(n.act(makeRole(o, n.space().id, { name: o.unnamed, position: top })));
    if (out.ok && out.made !== undefined) setEditing(out.made);
  };
  const role = () => n.roles().find((r) => r.id === editing()) ?? null;
  return (
    <div class="roles-settings">
      <Show
        when={role()}
        keyed
        fallback={
          <>
            <h1>{o.title}</h1>
            <p class="settings-note">{o.intro}</p>
            <div class="roles-bar">
              <label class="roles-search">
                <span class="visually-hidden">Search roles</span>
                <input type="search" placeholder="Search Roles" value={search()} onInput={(e) => { setSearch(e.currentTarget.value); }} />
              </label>
              <button type="button" class="primary roles-create" onClick={() => void create()}>
                {o.create}
              </button>
            </div>
            <Failed reason={making.failed()} />
            <table class="roles-list">
              <thead>
                <tr>
                  <th scope="col">Roles — {n.roles().length}</th>
                  <th scope="col">Members</th>
                  <th scope="col">
                    <span class="visually-hidden">Edit</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={shown()} fallback={<tr><td colSpan={3} class="empty">No roles yet.</td></tr>}>
                  {(r) => (
                    <tr class="roles-row" data-role={r.key}>
                      <th scope="row">
                        <span class="role-dot" style={{ "--role-colour": r.colour ?? undefined }} aria-hidden="true" />
                        <span class="role-name">{r.name}</span>
                      </th>
                      <td class="roles-members">
                        {holders(r.key).length} {n.icon("members")}
                      </td>
                      <td>
                        <button type="button" class="roles-edit" aria-label={`Edit ${r.name}`} onClick={() => { setEditing(r.id); }}>
                          {n.icon("edit")}
                        </button>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </>
        }
      >
        {(r) => <EditRole o={o} n={n} role={r} back={() => { setEditing(null); }} pick={setEditing} create={() => void create()} />}
      </Show>
    </div>
  );
}

type Tab = "display" | "members";

function EditRole(props: { o: RolesOptions; n: RolesNeeds; role: Role; back: () => void; pick: (id: string) => void; create: () => void }) {
  const { o, n } = props;
  const [tab, setTab] = createSignal<Tab>("display");
  const naming = useFailure();
  const setting = useFailure();
  const role = () => n.roles().find((r) => r.id === props.role.id) ?? props.role;
  const holders = () => members(n.space()).filter((b) => b.roles.includes(role().key));
  const set = (prop: string, value: Json) => setting.attempt(n.act({ do: "set", scope: role().id, prop, value }));
  const remove = async () => {
    const space = n.space().id;
    for (const h of holders()) {
      const out = await setting.attempt(n.act({ do: "revoke", scope: space, principal: h.id, role: role().key, deny: false }));
      if (!out.ok) return;
    }
    const hid = await setting.attempt(n.act({ do: "relate", scope: space, rel: "hides", to: role().id }));
    if (hid.ok) props.back();
  };
  return (
    <div class="role-edit">
      <nav class="role-edit-nav" aria-label="Roles">
        <button type="button" class="role-edit-back" onClick={props.back}>
          {n.icon("back")} Back
        </button>
        <button type="button" class="role-edit-create" aria-label={o.create} onClick={props.create}>
          {n.icon("add")}
        </button>
        <ul>
          <For each={n.roles()}>
            {(r) => (
              <li>
                <button type="button" class="role-edit-pick" aria-current={r.id === role().id ? "true" : undefined} onClick={() => { props.pick(r.id); }}>
                  <span class="role-dot" style={{ "--role-colour": r.colour ?? undefined }} aria-hidden="true" /> {r.name}
                </button>
              </li>
            )}
          </For>
        </ul>
      </nav>
      <section class="role-edit-body" aria-label={`Edit role ${role().name}`}>
        <h1 class="role-edit-title">Edit Role — {role().name}</h1>
        <div class="role-tabs" role="tablist">
          <button type="button" role="tab" class="role-tab" aria-selected={tab() === "display"} onClick={() => setTab("display")}>
            Display
          </button>
          <button type="button" role="tab" class="role-tab" aria-selected={tab() === "members"} onClick={() => setTab("members")}>
            Manage Members ({holders().length})
          </button>
        </div>
        <Switch>
          <Match when={tab() === "display"}>
            <div class="role-display" role="tabpanel">
              <label class="identity-field">
                <span class="identity-label">Role Name</span>
                <input class="role-name-input" value={role().name} maxLength={100} onChange={(e) => { void saveField(naming.attempt, () => n.act({ do: "set", scope: role().id, prop: "name", value: e.currentTarget.value.trim() === "" ? o.unnamed : e.currentTarget.value.trim() }), e.currentTarget, () => role().name); }} />
                <Failed reason={naming.failed()} />
              </label>
              <fieldset class="role-colours">
                <legend class="identity-label">Role Colour</legend>
                <p class="settings-note">{o.colourNote}</p>
                <div class="role-swatches" role="radiogroup" aria-label="Role colour">
                  <button type="button" role="radio" class="role-swatch" data-none="" aria-checked={role().colour === null} aria-label="No colour" onClick={() => void set("colour", null)} />
                  <For each={o.colours}>
                    {(c) => <button type="button" role="radio" class="role-swatch" style={{ "--role-colour": c }} aria-checked={role().colour?.toLowerCase() === c.toLowerCase()} aria-label={c} onClick={() => void set("colour", c)} />}
                  </For>
                </div>
              </fieldset>
              <Toggle label={o.hoist} on={role().hoist} change={(v) => void set("hoist", v)} />
              <Toggle label={o.mentionable} on={role().mentionable} change={(v) => void set("mentionable", v)} />
              <Failed reason={setting.failed()} />
              <button type="button" class="danger role-delete" onClick={() => void remove()}>
                Delete Role
              </button>
            </div>
          </Match>
          <Match when={tab() === "members"}>
            <RoleMembers n={n} role={role()} holders={holders()} />
          </Match>
        </Switch>
      </section>
    </div>
  );
}

function Toggle(props: { label: string; on: boolean; change: (on: boolean) => void }) {
  return (
    <label class="role-toggle">
      <span class="role-toggle-label">{props.label}</span>
      <input type="checkbox" role="switch" checked={props.on} onChange={(e) => { props.change(e.currentTarget.checked); }} />
    </label>
  );
}

function RoleMembers(props: { n: RolesNeeds; role: Role; holders: ReturnType<typeof beingsIn> }) {
  const { n } = props;
  const [search, setSearch] = createSignal("");
  const [adding, setAdding] = createSignal(false);
  const [chosen, setChosen] = createSignal<readonly string[]>([]);
  const changing = useFailure();
  const matches = (b: { id: string; name: string }) => n.nameOf(b).toLowerCase().includes(search().trim().toLowerCase());
  const others = createMemo(() => members(n.space()).filter((b) => !b.roles.includes(props.role.key)));
  const add = async () => {
    for (const id of chosen()) {
      const out = await changing.attempt(n.act({ do: "grant", scope: n.space().id, principal: id, role: props.role.key, until: null }));
      if (!out.ok) return;
    }
    setChosen([]);
    setAdding(false);
  };
  return (
    <div class="role-members" role="tabpanel">
      <div class="roles-bar">
        <label class="roles-search">
          <span class="visually-hidden">Search members</span>
          <input type="search" placeholder="Search Members" value={search()} onInput={(e) => { setSearch(e.currentTarget.value); }} />
        </label>
        <button type="button" class="primary role-members-add" onClick={() => setAdding(true)}>
          Add Members
        </button>
      </div>
      <Failed reason={changing.failed()} />
      <ul class="role-members-list">
        <For each={props.holders.filter(matches)} fallback={<li class="empty">No members have this role.</li>}>
          {(h) => (
            <li class="role-member" data-member={h.name}>
              <Avatar id={h.id} name={h.name} size={24} src={n.avatarOf(h)} />
              <span class="role-member-name">{n.nameOf(h)}</span>
              <button type="button" class="role-member-remove" aria-label={`Remove ${n.nameOf(h)} from ${props.role.name}`} onClick={() => void changing.attempt(n.act({ do: "revoke", scope: n.space().id, principal: h.id, role: props.role.key, deny: false }))}>
                {n.icon("close")}
              </button>
            </li>
          )}
        </For>
      </ul>
      <Show when={adding()}>
        <div class="role-add" role="group" aria-label={`Add members to ${props.role.name}`}>
          <h2 class="role-add-title">Add members</h2>
          <ul class="role-add-list">
            <For each={others()} fallback={<li class="empty">Everyone here has this role.</li>}>
              {(b) => (
                <li>
                  <label class="role-add-choice">
                    <input type="checkbox" checked={chosen().includes(b.id)} onChange={(e) => { setChosen(e.currentTarget.checked ? [...chosen(), b.id] : chosen().filter((x) => x !== b.id)); }} />
                    <Avatar id={b.id} name={b.name} size={24} src={n.avatarOf(b)} /> {n.nameOf(b)}
                  </label>
                </li>
              )}
            </For>
          </ul>
          <div class="role-add-foot">
            <button type="button" onClick={() => { setChosen([]); setAdding(false); }}>
              Cancel
            </button>
            <button type="button" class="primary role-add-done" disabled={chosen().length === 0} onClick={() => void add()}>
              Add
            </button>
          </div>
        </div>
      </Show>
    </div>
  );
}
