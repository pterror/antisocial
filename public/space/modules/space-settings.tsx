/**
 * A space's settings over everything, for whoever may change it: its name and description, who holds
 * its roles, and, opened beside the space, its look and what it's made of.
 */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { Action, Json, Outcome } from "../../../src/actions.ts";
import { beingsIn, titleOf, type Thing } from "../../things.ts";
import { Avatar } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { Modal } from "../surface.tsx";
import { Failed, useFailure } from "../../failure.tsx";

export interface SpaceSettingsOptions {
  /** What the space is called on this site ("Server", "Community"). */
  noun: string;
  /** The roles that can be given here, by role name, with what each is called. */
  roles: Record<string, string>;
}

/** Role names to what each is called; none given, the moderator role. */
function roleNames(raw: Json | undefined): Record<string, string> {
  const roles: Record<string, string> = {};
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) for (const [k, v] of Object.entries(raw)) if (typeof v === "string") roles[k] = v;
  return Object.keys(roles).length === 0 ? { mod: "Moderator" } : roles;
}

export const spaceSettingsOptions = options({
  noun: opt.text("Server"),
  roles: opt.json({ mod: "Moderator" }, roleNames),
});

export const decodeSpaceSettings = (o: Obj): SpaceSettingsOptions => spaceSettingsOptions.decode(o);

export interface SpaceSettingsNeeds {
  space: () => Thing;
  act: (action: Action) => Promise<Outcome>;
  isOpen: () => boolean;
  close: () => void;
  /** Opens the space's look in the style editor beside it; null when the viewer can't. */
  editLook: (() => void) | null;
  /** Opens what the space is made of in the composition editor; null when the viewer can't. */
  editLayout: (() => void) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function spaceSettings(o: SpaceSettingsOptions, n: SpaceSettingsNeeds) {
  return { draw: () => (n.isOpen() ? <Settings o={o} n={n} /> : null) };
}

type Section = "overview" | "roles" | "look" | "developer";

function Settings(props: { o: SpaceSettingsOptions; n: SpaceSettingsNeeds }) {
  const { o, n } = props;
  const [section, setSection] = useState<Section>("overview");
  const space = n.space();
  const topic = space.typed?.kind === "place" ? space.typed.topic : "";
  const naming = useFailure();
  const describing = useFailure();
  const granting = useFailure();
  const holders = beingsIn(space).filter((h) => !h.name.includes("(not here)"));
  const sections: [Section, string][] = [["overview", "Overview"], ["roles", "Roles"], ["look", "Appearance"], ["developer", "Developer"]];
  const open = (fn: (() => void) | null) => {
    if (fn === null) return;
    n.close();
    fn();
  };
  return (
    <Modal label={`${o.noun} settings`} class="settings-layer" onClose={n.close}>
      <nav class="settings-nav" aria-label="Settings">
        <h2 class="settings-group">{titleOf(space)}</h2>
        {sections.map(([k, label]) => (
          <button key={k} type="button" data-section={k} aria-current={section === k ? "page" : undefined} onClick={() => { setSection(k); }}>
            {label}
          </button>
        ))}
      </nav>
      <section class="settings-content">
        <button type="button" class="close" aria-label="Close settings" onClick={n.close}>
          {n.icon("close")}
        </button>
        {section === "overview" && (
          <>
            <h1>{o.noun} overview</h1>
            <label class="identity-field">
              <span class="identity-label">{o.noun} name</span>
              <input value={titleOf(space)} onChange={(e) => void naming.attempt(n.act({ do: "set", scope: space.id, prop: "name", value: e.currentTarget.value }))} />
              <Failed reason={naming.failed} />
            </label>
            <label class="identity-field">
              <span class="identity-label">Description</span>
              <textarea rows={3} value={topic} onChange={(e) => void describing.attempt(n.act({ do: "set", scope: space.id, prop: "topic", value: e.currentTarget.value }))} />
              <Failed reason={describing.failed} />
            </label>
          </>
        )}
        {section === "roles" && (
          <>
            <h1>Roles</h1>
            <p class="settings-note">Roles here are the core's roles on this space. A role that limits what someone may change one setting at a time (a role for names, another for the look) needs rights per prop, which the core doesn't have yet: today anyone who can write the space can change all of it.</p>
            <table class="roles-table">
              <thead>
                <tr>
                  <th scope="col">Member</th>
                  {Object.values(o.roles).map((r) => (
                    <th key={r} scope="col">{r}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {holders.map((h) => (
                  <tr key={h.id}>
                    <th scope="row">
                      <Avatar id={h.id} name={h.name} size={24} /> {h.name}
                    </th>
                    {Object.keys(o.roles).map((role) => (
                      <td key={role}>
                        <input
                          type="checkbox"
                          aria-label={`${h.name}: ${o.roles[role] ?? role}`}
                          checked={h.roles.includes(role)}
                          onChange={(e) => void granting.attempt(n.act(e.currentTarget.checked ? { do: "grant", scope: space.id, principal: h.id, role, until: null } : { do: "revoke", scope: space.id, principal: h.id, role, deny: false }))}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            <Failed reason={granting.failed} />
          </>
        )}
        {section === "look" && (
          <>
            <h1>Appearance</h1>
            <p class="settings-note">How this {o.noun.toLowerCase()} looks to everyone: a stylesheet, edited on the live page.</p>
            <button type="button" class="primary" data-open="look" disabled={n.editLook === null} onClick={() => { open(n.editLook); }}>
              Edit the look
            </button>
          </>
        )}
        {section === "developer" && (
          <>
            <h1>Developer</h1>
            <p class="settings-note">What this {o.noun.toLowerCase()} is made of: its parts and where each goes. Changing it changes the {o.noun.toLowerCase()} for everyone.</p>
            <button type="button" class="primary" data-open="layout" disabled={n.editLayout === null} onClick={() => { open(n.editLayout); }}>
              Edit the layout
            </button>
          </>
        )}
      </section>
    </Modal>
  );
}
