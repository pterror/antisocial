/**
 * The viewer's settings for this site, over everything: their account (names, pronouns, about, banner)
 * and the site's appearance (how messages are laid out). The viewer's theme for every site is the
 * browser's, not here.
 */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import type { Action, Outcome, Json } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { Show } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { IdentityForm, identityOf } from "../identity.tsx";
import { useRead } from "../read.ts";
import { Failed, useFailure, type Answered } from "../../failure.tsx";
import { Modal } from "../surface.tsx";

export interface UserSettingsOptions {
  /** The viewer's setting for message density, `cozy` or `compact`. */
  density: string;
}

export const userSettingsOptions = options({
  density: opt.text("roomful.density"),
});

export const decodeUserSettings = (o: Obj): UserSettingsOptions => userSettingsOptions.decode(o);

export interface UserSettingsNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
  isOpen: () => boolean;
  close: () => void;
  density: { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function userSettings(o: UserSettingsOptions, n: UserSettingsNeeds) {
  return { draw: () => (n.isOpen() ? <Settings n={n} /> : null) };
}

function Settings(props: { n: UserSettingsNeeds }) {
  const { n } = props;
  const [section, setSection] = useState<"account" | "appearance">("account");
  const t = useRead(n.changes, n.thing, [n.me(), 0]);
  const saving = useFailure();
  const density = n.density.get() === "compact" ? "compact" : "cozy";
  return (
    <Modal label="User settings" class="settings-layer" onClose={n.close}>
      <nav class="settings-nav" aria-label="Settings">
        <h2 class="settings-group">User settings</h2>
        <button type="button" aria-current={section === "account" ? "page" : undefined} onClick={() => { setSection("account"); }}>
          My account
        </button>
        <h2 class="settings-group">App settings</h2>
        <button type="button" aria-current={section === "appearance" ? "page" : undefined} onClick={() => { setSection("appearance"); }}>
          Appearance
        </button>
      </nav>
      <section class="settings-content">
        <button type="button" class="close" aria-label="Close settings" onClick={n.close}>
          {n.icon("close")}
        </button>
        {section === "account" && (
          <>
            <h1>My account</h1>
            <Show load={t}>{(being) => { const p = identityOf(being); return p === null ? null : <IdentityForm me={p} act={n.act} fields={["name", "handle", "pronouns", "bio", "banner"]} />; }}</Show>
          </>
        )}
        {section === "appearance" && (
          <>
            <h1>Appearance</h1>
            <p class="settings-note">Your theme for every site is in the browser's menu.</p>
            <fieldset class="settings-choice">
              <legend>Message display</legend>
              {(["cozy", "compact"] as const).map((d) => (
                <label key={d}>
                  <input type="radio" name="density" checked={density === d} onChange={() => void saving.attempt(n.density.set(d))} /> {d === "cozy" ? "Cozy" : "Compact"}
                </label>
              ))}
              <Failed reason={saving.failed} />
            </fieldset>
          </>
        )}
      </section>
    </Modal>
  );
}
