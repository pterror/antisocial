/**
 * A space's roles, as a page of its settings: each with its name, its color, whether its members are
 * listed apart and whether anyone may mention it, and who has it. Names take the color of the highest
 * role that has one.
 */
import { createSignal, For, Match, Show, Switch, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { Failed, saveField, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import type { Shown } from "../people.ts";

export const rolesOptions = options({
  title: opt.text("Roles"),
  intro: opt.text("Use roles to group your server members."),
  /** The colors offered for a role, in the order shown; a role may also have none. */
  colors: opt.texts(["#2fb38f", "#3fbf5f", "#3d8fd9", "#8f5fcf", "#d94f8a", "#e6b422", "#e2803a", "#d9534f", "#98a3a8", "#5f7380", "#1f7a62", "#2a8040", "#2a5f99", "#5f3d8a", "#9c2d5f", "#a87a12", "#a35a1f", "#8f302c", "#6f7a80", "#3f4f59"]),
  create: opt.text("Create Role"),
  /** What a new role is called until it's renamed. */
  unnamed: opt.text("new role"),
  apart: opt.text("Display role members separately from online members"),
  mentionable: opt.text("Allow anyone to @mention this role"),
  colorNote: opt.text("Members use the color of the highest role they have on the roles list."),
});

export type RolesOptions = ReturnType<typeof rolesOptions.decode>;

export interface ShownRole {
  id: Key;
  name: string;
  color: string | null;
  apart: boolean;
  mentionable: boolean;
  /** How many have it. */
  people: number;
  /** Whether it's below the viewer, who may then change it and give it. */
  below: boolean;
}

export interface RolesNeeds {
  /** Highest first. */
  roles: () => readonly ShownRole[];
  /** Who has a role, read while it's being changed. */
  holders: (role: () => Key) => () => readonly Key[];
  members: () => readonly Shown[];
  who: (id: Key) => Shown;
  /** Makes one under those there are, and says which it is. */
  create: (name: string) => Promise<Answered & { thing?: Key | null }>;
  change: (role: Key, to: { name?: string; color?: string; apart?: boolean; mentionable?: boolean }) => Promise<Answered>;
  give: (role: Key, person: Key, yes: boolean) => Promise<Answered>;
  remove: (role: Key) => Promise<Answered>;
  icon: (meaning: string, label?: string) => JSX.Element;
}

const Dot = (props: { color: string | null }) => <span class="role-dot" style={{ "--role-colour": props.color ?? undefined }} aria-hidden="true" />;

function Search(props: { label: string; placeholder: string; set: (text: string) => void }) {
  return (
    <label class="roles-search">
      <span class="visually-hidden">{props.label}</span>
      <input type="search" placeholder={props.placeholder} onInput={(e) => { props.set(e.currentTarget.value.trim().toLowerCase()); }} />
    </label>
  );
}

export function RolesPage(props: { o: RolesOptions; n: RolesNeeds }) {
  const { o, n } = props;
  const [editing, setEditing] = createSignal<Key | null>(null);
  const [search, setSearch] = createSignal("");
  const making = useFailure();
  const create = async () => {
    const out = await n.create(o.unnamed);
    await making.attempt(Promise.resolve(out));
    if (out.ok && out.thing != null) setEditing(out.thing);
  };
  const role = () => n.roles().find((r) => r.id === editing());
  return (
    <div class="roles-settings">
      <Show
        when={role()}
        fallback={
          <>
            <h1>{o.title}</h1>
            <p class="settings-note">{o.intro}</p>
            <div class="roles-bar">
              <Search label="Search roles" placeholder="Search Roles" set={setSearch} />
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
                <For each={n.roles().filter((r) => r.name.toLowerCase().includes(search()))} fallback={<tr><td colSpan={3} class="empty">No roles yet.</td></tr>}>
                  {(r) => (
                    <tr class="roles-row" data-role={r.id}>
                      <th scope="row">
                        <Dot color={r.color} />
                        <span class="role-name">{r.name}</span>
                      </th>
                      <td class="roles-members">
                        {r.people} {n.icon("members")}
                      </td>
                      <td>
                        <Show when={r.below}>
                          <button type="button" class="roles-edit" aria-label={`Edit ${r.name}`} onClick={() => { setEditing(r.id); }}>
                            {n.icon("edit")}
                          </button>
                        </Show>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </>
        }
      >
        {(r) => <EditRole o={o} n={n} role={r()} pick={setEditing} create={() => void create()} creating={making.failed()} />}
      </Show>
    </div>
  );
}

function EditRole(props: { o: RolesOptions; n: RolesNeeds; role: ShownRole; pick: (id: Key | null) => void; create: () => void; creating: string | null }) {
  const { o, n } = props;
  const [tab, setTab] = createSignal<"display" | "members">("display");
  const naming = useFailure();
  const setting = useFailure();
  const set = (to: Parameters<RolesNeeds["change"]>[1]) => void setting.attempt(n.change(props.role.id, to));
  return (
    <div class="role-edit">
      <nav class="role-edit-nav" aria-label="Roles">
        <button type="button" class="role-edit-back" onClick={() => { props.pick(null); }}>
          {n.icon("back")} Back
        </button>
        <button type="button" class="role-edit-create" aria-label={o.create} onClick={props.create}>
          {n.icon("add")}
        </button>
        <Failed reason={props.creating} />
        <ul>
          <For each={n.roles().filter((r) => r.below)}>
            {(r) => (
              <li>
                <button type="button" class="role-edit-pick" aria-current={r.id === props.role.id ? "true" : undefined} onClick={() => { props.pick(r.id); }}>
                  <Dot color={r.color} /> {r.name}
                </button>
              </li>
            )}
          </For>
        </ul>
      </nav>
      <section class="role-edit-body" aria-label={`Edit role ${props.role.name}`}>
        <h1 class="role-edit-title">Edit Role — {props.role.name}</h1>
        <div class="role-tabs" role="tablist">
          <button type="button" role="tab" class="role-tab" aria-selected={tab() === "display"} onClick={() => setTab("display")}>
            Display
          </button>
          <button type="button" role="tab" class="role-tab" aria-selected={tab() === "members"} onClick={() => setTab("members")}>
            Manage Members ({props.role.people})
          </button>
        </div>
        <Switch>
          <Match when={tab() === "display"}>
            <div class="role-display" role="tabpanel">
              <label class="identity-field">
                <span class="identity-label">Role Name</span>
                <input class="role-name-input" value={props.role.name} maxLength={100} onChange={(e) => { const name = e.currentTarget.value.trim(); void saveField(naming.attempt, () => n.change(props.role.id, { name: name === "" ? o.unnamed : name }), e.currentTarget, () => props.role.name); }} />
                <Failed reason={naming.failed()} />
              </label>
              <fieldset class="role-colours">
                <legend class="identity-label">Role Color</legend>
                <p class="settings-note">{o.colorNote}</p>
                <div class="role-swatches" role="radiogroup" aria-label="Role color">
                  <button type="button" role="radio" class="role-swatch" data-none="" aria-checked={props.role.color === null} aria-label="No color" onClick={() => { set({ color: "" }); }} />
                  <For each={o.colors}>
                    {(c) => <button type="button" role="radio" class="role-swatch" style={{ "--role-colour": c }} aria-checked={props.role.color?.toLowerCase() === c.toLowerCase()} aria-label={c} onClick={() => { set({ color: c }); }} />}
                  </For>
                </div>
              </fieldset>
              <Toggle label={o.apart} on={props.role.apart} change={(apart) => { set({ apart }); }} />
              <Toggle label={o.mentionable} on={props.role.mentionable} change={(mentionable) => { set({ mentionable }); }} />
              <Failed reason={setting.failed()} />
              <button type="button" class="danger role-delete" onClick={() => void setting.attempt(n.remove(props.role.id))}>
                Delete Role
              </button>
            </div>
          </Match>
          <Match when={tab() === "members"}>
            <RoleMembers n={n} role={props.role} />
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

function RoleMembers(props: { n: RolesNeeds; role: ShownRole }) {
  const { n } = props;
  const holders = n.holders(() => props.role.id);
  const [search, setSearch] = createSignal("");
  const [adding, setAdding] = createSignal(false);
  const [chosen, setChosen] = createSignal<readonly Key[]>([]);
  const changing = useFailure();
  const shown = () => holders().map(n.who).filter((p) => p.name.toLowerCase().includes(search()));
  const others = () => { const has = new Set(holders()); return n.members().filter((m) => !has.has(m.id)); };
  const close = () => { setChosen([]); setAdding(false); };
  const add = async () => {
    const all = Promise.all(chosen().map((p) => n.give(props.role.id, p, true)));
    if ((await changing.attempt(all.then((outs) => outs.find((o) => !o.ok) ?? { ok: true as const }))).ok) close();
  };
  return (
    <div class="role-members" role="tabpanel">
      <div class="roles-bar">
        <Search label="Search members" placeholder="Search Members" set={setSearch} />
        <button type="button" class="primary role-members-add" onClick={() => setAdding(true)}>
          Add Members
        </button>
      </div>
      <Failed reason={changing.failed()} />
      <ul class="role-members-list">
        <For each={shown()} fallback={<li class="empty">No members have this role.</li>}>
          {(p) => (
            <li class="role-member" data-member={p.name}>
              <Avatar id={p.id} name={p.name} size={24} src={p.picture} />
              <span class="role-member-name">{p.name}</span>
              <button type="button" class="role-member-remove" aria-label={`Remove ${p.name} from ${props.role.name}`} onClick={() => void changing.attempt(n.give(props.role.id, p.id, false))}>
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
              {(p) => (
                <li>
                  <label class="role-add-choice">
                    <input type="checkbox" checked={chosen().includes(p.id)} onChange={(e) => { setChosen(e.currentTarget.checked ? [...chosen(), p.id] : chosen().filter((x) => x !== p.id)); }} />
                    <Avatar id={p.id} name={p.name} size={24} src={p.picture} /> {p.name}
                  </label>
                </li>
              )}
            </For>
          </ul>
          <div class="role-add-foot">
            <button type="button" onClick={close}>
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
