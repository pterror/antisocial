/**
 * The viewer's settings for this site, over everything: their account (names, pronouns, about,
 * banner), their profile's pictures, the pages other modules bring, and how the site lays messages
 * out. Their theme for every site is the browser's, not here.
 */
import { createSignal, For, Match, Show, Switch, type JSX } from "solid-js";
import { Ready } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import type { Loaded } from "../../public/space/read.ts";
import { Modal } from "../../public/space/surface.tsx";
import { FIELDS, IdentityForm, PROFILE_PICTURES, ProfilePictures, type Field, type ProfilePicturesProps } from "../identity.tsx";
import type { Profile } from "../parts/profiles.ts";
import type { Section } from "../parts/sections.ts";

export const userSettingsOptions = options({
  /** The viewer's setting for message density, `cozy` or `compact`. */
  density: opt.text("roomful.density"),
  /** The profile's pictures changed under Profiles; none, and there's no such page. */
  pictures: opt.choices(PROFILE_PICTURES, [...PROFILE_PICTURES]),
  /** Which of those can be taken away. */
  removable: opt.choices(PROFILE_PICTURES, [...PROFILE_PICTURES]),
  crop: opt.bool(true),
});

export type UserSettingsOptions = ReturnType<typeof userSettingsOptions.decode>;

export interface UserSettingsNeeds {
  me: () => Loaded<Profile | null>;
  save: (field: Field, value: string) => Promise<Answered>;
  change: ProfilePicturesProps["change"];
  isOpen: () => boolean;
  close: () => void;
  density: { get: () => unknown; set: (v: "cozy" | "compact") => Promise<Answered> };
  sections: () => readonly Section[];
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function userSettings(o: UserSettingsOptions, n: UserSettingsNeeds) {
  return { draw: () => <Show when={n.isOpen()}><Settings o={o} n={n} /></Show> };
}

const ACCOUNT = "My account";
const PROFILES = "Profiles";
const APPEARANCE = "Appearance";

function Settings(props: { o: UserSettingsOptions; n: UserSettingsNeeds }) {
  const { o, n } = props;
  const [page, setPage] = createSignal(ACCOUNT);
  const brought = () => n.sections().find((s) => s.label === page());
  const Entry = (p: { label: string; section: string }) => (
    <button type="button" data-section={p.section} aria-current={page() === p.label ? "page" : undefined} onClick={() => { setPage(p.label); }}>
      {p.label}
    </button>
  );
  const Me = (p: { children: (me: () => Profile) => JSX.Element }) => <Ready load={n.me()}>{(me) => <Show when={me}>{(profile) => p.children(profile)}</Show>}</Ready>;
  return (
    <Modal label="User settings" class="settings-layer" onClose={n.close}>
      <nav class="settings-nav" aria-label="Settings">
        <h2 class="settings-group">User settings</h2>
        <Entry label={ACCOUNT} section="account" />
        <Show when={o.pictures.length > 0}>
          <Entry label={PROFILES} section="profiles" />
        </Show>
        <For each={n.sections().map((s) => s.label)}>{(label) => <Entry label={label} section="more" />}</For>
        <h2 class="settings-group">App settings</h2>
        <Entry label={APPEARANCE} section="appearance" />
      </nav>
      <section class="settings-content">
        <button type="button" class="close" aria-label="Close settings" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
        <Switch fallback={<Show when={brought()?.label} keyed>{(label) => n.sections().find((s) => s.label === label)?.draw()}</Show>}>
          <Match when={page() === ACCOUNT}>
            <h1>My account</h1>
            <Me>{(me) => <IdentityForm me={me()} save={n.save} fields={FIELDS} />}</Me>
          </Match>
          <Match when={page() === PROFILES}>
            <h1>Profiles</h1>
            <p class="settings-note">How you look everywhere. A server profile, from a server's menu, shows there instead.</p>
            <Me>
              {(me) => (
                <section class="settings-profile-preview">
                  <ProfilePictures me={me()} pictures={o.pictures} removable={o.removable} crop={o.crop} size={80} change={n.change} icon={n.icon} />
                  <p class="settings-profile-name">{me().name}</p>
                </section>
              )}
            </Me>
          </Match>
          <Match when={page() === APPEARANCE}>
            <h1>Appearance</h1>
            <p class="settings-note">Your theme for every site is in the browser's menu.</p>
            <Density n={n} />
          </Match>
        </Switch>
      </section>
    </Modal>
  );
}

function Density(props: { n: UserSettingsNeeds }) {
  const saving = useFailure();
  const now = () => (props.n.density.get() === "compact" ? "compact" : "cozy");
  return (
    <fieldset class="settings-choice">
      <legend>Message display</legend>
      <For each={["cozy", "compact"] as const}>
        {(d) => (
          <label>
            <input type="radio" name="density" checked={now() === d} onChange={(e) => { const radio = e.currentTarget; void saving.attempt(props.n.density.set(d)).then((out) => { if (!out.ok) radio.checked = now() === d; }); }} />{" "}
            {d === "cozy" ? "Cozy" : "Compact"}
          </label>
        )}
      </For>
      <Failed reason={saving.failed()} />
    </fieldset>
  );
}
