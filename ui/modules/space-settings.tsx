/** A space's settings over everything: its pictures, name and description, and the pages other modules bring, each for whoever may change what's on it. */
import { createSignal, For, Show, type JSX } from "solid-js";
import { Avatar, Banner, hueOf } from "../../public/common.tsx";
import { Failed, saveField, useFailure, type Answered } from "../../public/failure.tsx";
import { opt, options } from "../../public/space/options.ts";
import { Modal } from "../../public/space/surface.tsx";
import type { Section } from "../parts/sections.ts";
import { PictureChooser, type PictureProps } from "../picture.tsx";

const PICTURES = ["icon", "banner"] as const;
type PlacePicture = (typeof PICTURES)[number];

export const spaceSettingsOptions = options({
  /** What the space is called on this site ("Server", "Community"). */
  noun: opt.text("Server"),
  /** Those that are changed on the overview. */
  pictures: opt.choices(PICTURES, ["icon"]),
  crop: opt.bool(true),
});

export type SpaceSettingsOptions = ReturnType<typeof spaceSettingsOptions.decode>;

export interface SpaceSettingsNeeds {
  space: () => { id: string; name: string; about: string };
  picture: (use: PlacePicture) => string | null;
  /** Whether the viewer may change what the overview says. */
  mayEdit: () => boolean;
  rename: (name: string) => Promise<Answered>;
  describe: (about: string) => Promise<Answered>;
  change: (use: PlacePicture) => { save: PictureProps["save"]; remove: () => Promise<Answered> };
  isOpen: () => boolean;
  close: () => void;
  sections: () => readonly Section[];
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** The shape each is cropped to, width over height. */
const ASPECT: Readonly<Record<PlacePicture, number>> = { icon: 1, banner: 4 };

export function spaceSettings(o: SpaceSettingsOptions, n: SpaceSettingsNeeds) {
  return { draw: () => <Show when={n.isOpen()}><Settings o={o} n={n} /></Show> };
}

function Settings(props: { o: SpaceSettingsOptions; n: SpaceSettingsNeeds }) {
  const { o, n } = props;
  const pages = (): readonly Section[] => [...(n.mayEdit() ? [{ label: "Overview", draw: () => <Overview o={o} n={n} /> }] : []), ...n.sections()];
  const [chosen, setChosen] = createSignal<string | null>(null);
  // By its name, so a page stays as it's drawn while the list of them is made again.
  const at = () => (pages().some((p) => p.label === chosen()) ? chosen() : (pages()[0]?.label ?? null));
  return (
    <Modal label={`${o.noun} settings`} class="settings-layer" onClose={n.close}>
      <nav class="settings-nav" aria-label="Settings">
        <h2 class="settings-group">{n.space().name}</h2>
        <For each={pages().map((p) => p.label)}>
          {(label) => (
            <button type="button" data-section={label === "Overview" ? "overview" : label} aria-current={at() === label ? "page" : undefined} onClick={() => { setChosen(label); }}>
              {label}
            </button>
          )}
        </For>
      </nav>
      <section class="settings-content">
        <button type="button" class="close" aria-label="Close settings" onClick={() => { n.close(); }}>
          {n.icon("close")}
        </button>
        <Show when={at()} keyed>{(label) => pages().find((p) => p.label === label)?.draw()}</Show>
      </section>
    </Modal>
  );
}

function Overview(props: { o: SpaceSettingsOptions; n: SpaceSettingsNeeds }) {
  const { o, n } = props;
  const naming = useFailure();
  const describing = useFailure();
  return (
    <>
      <h1>{o.noun} overview</h1>
      <Show when={o.pictures.length > 0}>
        <div class="space-pictures">
          <For each={o.pictures}>
            {(use) => {
              const label = use === "icon" ? `${o.noun} icon` : "Banner";
              const change = n.change(use);
              return (
                <div class="identity-field space-picture" data-field={use}>
                  <span class="identity-label">{label}</span>
                  <PictureChooser label={`Change ${label.toLowerCase()}`} prop={use} aspect={o.crop ? ASPECT[use] : null} round={use === "icon"} save={change.save} remove={n.picture(use) === null ? null : change.remove} icon={n.icon}>
                    {use === "icon" ? <Avatar id={n.space().id} name={n.space().name} size={100} src={n.picture("icon")} /> : <Banner class="space-banner-preview" colour={`hsl(${String(hueOf(n.space().id))} 50% 45%)`} src={n.picture("banner")} />}
                  </PictureChooser>
                </div>
              );
            }}
          </For>
        </div>
      </Show>
      <label class="identity-field">
        <span class="identity-label">{o.noun} name</span>
        <input value={n.space().name} onChange={(e) => {
          const field = e.currentTarget;
          const name = field.value.trim();
          if (name === "") field.value = n.space().name;
          else void saveField(naming.attempt, () => n.rename(name), field, () => n.space().name);
        }} />
        <Failed reason={naming.failed()} />
      </label>
      <label class="identity-field">
        <span class="identity-label">Description</span>
        <textarea rows={3} value={n.space().about} onChange={(e) => { const about = e.currentTarget.value; void saveField(describing.attempt, () => n.describe(about), e.currentTarget, () => n.space().about); }} />
        <Failed reason={describing.failed()} />
      </label>
    </>
  );
}
