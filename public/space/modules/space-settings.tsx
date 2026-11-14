/**
 * A space's settings over everything, for whoever may change it: its pictures, name and description, who holds
 * its roles, and, opened beside the space, its look and what it's made of.
 */
import { createSignal, For, Match, Show, Switch, type JSX } from "solid-js";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { beingsIn, titleOf, type Thing } from "../../things.ts";
import { Avatar, Banner, hueOf } from "../../common.tsx";
import { PLACE_PICTURES, type Picture, type PlacePicture } from "../../../src/kinds.ts";
import { PictureChooser, type PictureNeeds } from "../picture.tsx";
import { opt, options, type Obj } from "../options.ts";
import { Modal } from "../surface.tsx";
import { Failed, saveField, useFailure } from "../../failure.tsx";

export interface SpaceSettingsOptions {
  /** What the space is called on this site ("Server", "Community"). */
  noun: string;
  /** The roles that can be given here, by role name, with what each is called; none, and the settings have no table of them (a space whose roles another part keeps). */
  roles: Record<string, string>;
  /** The space's pictures changed in its overview: a server's icon, a community's icon and banner. */
  pictures: PlacePicture[];
  crop: boolean;
}

/** Role names to what each is called; not an object, the moderator role. */
function roleNames(raw: Json | undefined): Record<string, string> {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return { mod: "Moderator" };
  const roles: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) if (typeof v === "string") roles[k] = v;
  return roles;
}

export const spaceSettingsOptions = options({
  noun: opt.text("Server"),
  roles: opt.json({ mod: "Moderator" }, roleNames),
  pictures: opt.choices(PLACE_PICTURES, []),
  crop: opt.bool(true),
});

export const decodeSpaceSettings = (o: Obj): SpaceSettingsOptions => spaceSettingsOptions.decode(o);

export interface SpaceSettingsNeeds extends PictureNeeds {
  /** Where a picture a view names is served. */
  picture: (p: Picture) => string;
  space: () => Thing;
  act: (action: Action) => Promise<Outcome>;
  isOpen: () => boolean;
  close: () => void;
  /** Opens the space's look in the style editor beside it; null when the viewer can't. */
  editLook: () => (() => void) | null;
  /** Opens what the space is made of in the composition editor; null when the viewer can't. */
  editLayout: () => (() => void) | null;
  /** More of the space's settings, each opened over the space by another part of it (its emoji, its notifications). */
  more: () => readonly { label: string; open: () => void }[];
  /** Pages other parts draw inside the settings (the space's emoji, its invites, its audit log), each under its own entry. */
  sections: () => readonly { label: string; draw: () => JSX.Element }[];
}

/** The shape each of a space's pictures is cropped to (width over height). */
const ASPECT: Readonly<Record<PlacePicture, number>> = { icon: 1, bannerImage: 4 };

export function spaceSettings(o: SpaceSettingsOptions, n: SpaceSettingsNeeds) {
  return {
    draw: () => (
      <Show when={n.isOpen()}>
        <Settings o={o} n={n} />
      </Show>
    ),
  };
}

/** One of the settings' own pages, or another part's, by its place in `sections`. */
type Section = "overview" | "roles" | "look" | "developer" | number;

function Settings(props: { o: SpaceSettingsOptions; n: SpaceSettingsNeeds }) {
  const { o, n } = props;
  const [section, setSection] = createSignal<Section>("overview");
  const topic = () => {
    const t = n.space().typed;
    return t?.kind === "place" ? t.topic : "";
  };
  const naming = useFailure();
  const describing = useFailure();
  const granting = useFailure();
  const holders = () => beingsIn(n.space()).filter((h) => !h.name.includes("(not here)"));
  // The space's own pages first, the ones other parts bring next, how it's made last.
  const first: [Section, string][] = [["overview", "Overview"], ...(Object.keys(o.roles).length === 0 ? [] : [["roles", "Roles"] as [Section, string]])];
  const last: [Section, string][] = [["look", "Appearance"], ["developer", "Developer"]];
  const own = (list: [Section, string][]) => (
    <For each={list}>
      {([k, label]) => (
        <button type="button" data-section={k} aria-current={section() === k ? "page" : undefined} onClick={() => { setSection(k); }}>
          {label}
        </button>
      )}
    </For>
  );
  const open = (fn: (() => void) | null) => {
    if (fn === null) return;
    n.close();
    fn();
  };
  return (
    <Modal label={`${o.noun} settings`} class="settings-layer" onClose={n.close}>
      <nav class="settings-nav" aria-label="Settings">
        <h2 class="settings-group">{titleOf(n.space())}</h2>
        {own(first)}
        <For each={n.sections()}>
          {(m, i) => (
            <button type="button" data-section={m.label} aria-current={section() === i() ? "page" : undefined} onClick={() => { setSection(i()); }}>
              {m.label}
            </button>
          )}
        </For>
        <For each={n.more()}>
          {(m) => (
            <button type="button" data-section="more" onClick={() => { n.close(); m.open(); }}>
              {m.label}
            </button>
          )}
        </For>
        {own(last)}
      </nav>
      <section class="settings-content">
        <button type="button" class="close" aria-label="Close settings" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
        <Switch>
          <Match when={(() => { const k = section(); return typeof k === "number" ? n.sections()[k] : undefined; })()} keyed>
            {(m) => m.draw()}
          </Match>
          <Match when={section() === "overview"}>
            <h1>{o.noun} overview</h1>
            <Show when={o.pictures.length > 0}>
              <div class="space-pictures">
                <For each={o.pictures}>
                  {(p) => {
                    const held = () => { const t = n.space().typed; return t?.kind === "place" ? t[p] : undefined; };
                    const src = () => { const h = held(); return h === undefined ? null : n.picture(h); };
                    const label = p === "icon" ? `${o.noun} icon` : "Banner";
                    return (
                      <div class="identity-field space-picture" data-field={p}>
                        <span class="identity-label">{label}</span>
                        <PictureChooser label={`Change ${label.toLowerCase()}`} prop={p} aspect={o.crop ? ASPECT[p] : null} round={p === "icon"} own={held() !== undefined} into={() => Promise.resolve({ ok: true as const, scope: n.space().id })} n={n}>
                          {p === "icon" ? <Avatar id={n.space().id} name={titleOf(n.space())} size={100} src={src()} /> : <Banner class="space-banner-preview" colour={`hsl(${String(hueOf(n.space().id))} 50% 45%)`} src={src()} />}
                        </PictureChooser>
                      </div>
                    );
                  }}
                </For>
              </div>
            </Show>
            <label class="identity-field">
              <span class="identity-label">{o.noun} name</span>
              <input value={titleOf(n.space())} onChange={(e) => { void saveField(naming.attempt, () => n.act({ do: "set", scope: n.space().id, prop: "name", value: e.currentTarget.value }), e.currentTarget, () => titleOf(n.space())); }} />
              <Failed reason={naming.failed()} />
            </label>
            <label class="identity-field">
              <span class="identity-label">Description</span>
              <textarea rows={3} value={topic()} onChange={(e) => { void saveField(describing.attempt, () => n.act({ do: "set", scope: n.space().id, prop: "topic", value: e.currentTarget.value }), e.currentTarget, topic); }} />
              <Failed reason={describing.failed()} />
            </label>
          </Match>
          <Match when={section() === "roles"}>
            <h1>Roles</h1>
            <p class="settings-note">Roles here are the core's roles on this space. A role that limits what someone may change one setting at a time (a role for names, another for the look) needs rights per prop, which the core doesn't have yet: today anyone who can write the space can change all of it.</p>
            <table class="roles-table">
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  <For each={Object.values(o.roles)}>{(r) => <th scope="col">{r}</th>}</For>
                </tr>
              </thead>
              <tbody>
                <For each={holders()}>
                  {(h) => (
                    <tr>
                      <th scope="row">
                        <Avatar id={h.id} name={h.name} size={24} src={h.avatar === undefined ? null : n.picture(h.avatar)} /> {h.name}
                      </th>
                      <For each={Object.keys(o.roles)}>
                        {(role) => (
                          <td>
                            <input
                              type="checkbox"
                              aria-label={`${h.name}: ${o.roles[role] ?? role}`}
                              checked={h.roles.includes(role)}
                              onChange={(e) => {
                                const box = e.currentTarget;
                                const scope = n.space().id;
                                void granting.attempt(n.act(box.checked ? { do: "grant", scope, principal: h.id, role, until: null } : { do: "revoke", scope, principal: h.id, role, deny: false })).then((out) => {
                                  if (!out.ok) box.checked = h.roles.includes(role);
                                });
                              }}
                            />
                          </td>
                        )}
                      </For>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
            <Failed reason={granting.failed()} />
          </Match>
          <Match when={section() === "look"}>
            <h1>Appearance</h1>
            <p class="settings-note">How this {o.noun.toLowerCase()} looks to everyone: a stylesheet, edited on the live page.</p>
            <button type="button" class="primary" data-open="look" disabled={n.editLook() === null} onClick={() => { open(n.editLook()); }}>
              Edit the look
            </button>
          </Match>
          <Match when={section() === "developer"}>
            <h1>Developer</h1>
            <p class="settings-note">What this {o.noun.toLowerCase()} is made of: its parts and where each goes. Changing it changes the {o.noun.toLowerCase()} for everyone.</p>
            <button type="button" class="primary" data-open="layout" disabled={n.editLayout() === null} onClick={() => { open(n.editLayout()); }}>
              Edit the layout
            </button>
          </Match>
        </Switch>
      </section>
    </Modal>
  );
}
