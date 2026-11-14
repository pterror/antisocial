/**
 * The viewer's settings for this site, over everything: their account (names, pronouns, about, banner)
 * and the site's appearance (how messages are laid out). The viewer's theme for every site is the
 * browser's, not here.
 */
import { createSignal, For, Match, Show, Switch, type JSX } from "solid-js";
import type { Action, Outcome, Json } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { Ready } from "../../common.tsx";
import { opt, options, type Obj } from "../options.ts";
import { IdentityForm, identityOf, Presenters, type PresentersNeeds } from "../identity.tsx";
import { createRead } from "../read.ts";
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

export interface UserSettingsNeeds extends PresentersNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
  isOpen: () => boolean;
  close: () => void;
  density: { get: () => Json | undefined; set: (v: Json) => Promise<Answered> };
  /** Sections other parts bring to the viewer's own settings (their data). */
  more: () => readonly { label: string; draw: () => JSX.Element }[];
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function userSettings(_o: UserSettingsOptions, n: UserSettingsNeeds) {
  return {
    draw: () => (
      <Show when={n.isOpen()}>
        <Settings n={n} />
      </Show>
    ),
  };
}

function Settings(props: { n: UserSettingsNeeds }) {
  const { n } = props;
  const [section, setSection] = createSignal<string>("account");
  const t = createRead(n.changes, n.thing, () => [n.me(), 0]);
  const saving = useFailure();
  const density = () => (n.density.get() === "compact" ? "compact" : "cozy");
  return (
    <Modal label="User settings" class="settings-layer" onClose={n.close}>
      <nav class="settings-nav" aria-label="Settings">
        <h2 class="settings-group">User settings</h2>
        <button type="button" aria-current={section() === "account" ? "page" : undefined} onClick={() => { setSection("account"); }}>
          My account
        </button>
        <For each={n.more()}>
          {(m) => (
            <button type="button" data-section="more" aria-current={section() === m.label ? "page" : undefined} onClick={() => { setSection(m.label); }}>
              {m.label}
            </button>
          )}
        </For>
        <h2 class="settings-group">App settings</h2>
        <button type="button" aria-current={section() === "appearance" ? "page" : undefined} onClick={() => { setSection("appearance"); }}>
          Appearance
        </button>
      </nav>
      <section class="settings-content">
        <button type="button" class="close" aria-label="Close settings" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
        <Switch>
          <Match when={section() === "account"}>
            <h1>My account</h1>
            <Ready load={t()}>
              {(being) => <Show when={identityOf(being)}>{(p) => (
                <>
                  <IdentityForm me={p()} act={n.act} fields={["name", "handle", "pronouns", "bio", "banner"]} />
                  <Presenters me={p()} n={n} />
                </>
              )}</Show>}
            </Ready>
          </Match>
          <Match when={section() === "appearance"}>
            <h1>Appearance</h1>
            <p class="settings-note">Your theme for every site is in the browser's menu.</p>
            <fieldset class="settings-choice">
              <legend>Message display</legend>
              <For each={["cozy", "compact"] as const}>
                {(d) => (
                  <label>
                    <input
                      type="radio"
                      name="density"
                      checked={density() === d}
                      onChange={(e) => {
                        const radio = e.currentTarget;
                        void saving.attempt(n.density.set(d)).then((out) => {
                          if (!out.ok) radio.checked = density() === d;
                        });
                      }}
                    />{" "}
                    {d === "cozy" ? "Cozy" : "Compact"}
                  </label>
                )}
              </For>
              <Failed reason={saving.failed()} />
            </fieldset>
          </Match>
          <For each={n.more()}>{(m) => <Match when={section() === m.label}>{m.draw()}</Match>}</For>
        </Switch>
      </section>
    </Modal>
  );
}
