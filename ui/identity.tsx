/** Editing how one is known: the fields of one's profile, and its pictures as the profile shows them. */
import { createSignal, For, Show, type JSX } from "solid-js";
import { Avatar, Banner } from "../public/common.tsx";
import { Failed, saveField, useFailure, type Answered } from "../public/failure.tsx";
import type { Profile } from "./parts/profiles.ts";
import { PictureChooser, type PictureProps } from "./picture.tsx";

const COLORS = ["#5865f2", "#e8590c", "#2f9e44", "#c2255c", "#1971c2", "#6741d9", "#495057", "#f08c00"];

export const FIELDS = ["name", "handle", "pronouns", "about", "banner"] as const;
export type Field = (typeof FIELDS)[number];

/** Each field is saved when it's committed (on change, not per keystroke). */
export function IdentityForm(props: { me: Profile; save: (field: Field, value: string) => Promise<Answered>; fields: readonly Field[] }) {
  const [saved, setSaved] = createSignal<Field | null>(null);
  const [tried, setTried] = createSignal<Field | null>(null);
  const saving = useFailure();
  /** A text field's committed value, put back to what's held if refused. */
  const set = (field: Field, value: string, input: HTMLInputElement | HTMLTextAreaElement, held: () => string) => {
    setTried(field);
    void saveField(saving.attempt, () => props.save(field, value), input, held).then((ok) => { setSaved(ok ? field : null); });
  };
  const choose = (value: string) => {
    setTried("banner");
    void saving.attempt(props.save("banner", value)).then((o) => { setSaved(o.ok ? "banner" : null); });
  };
  const failed = (field: Field) => (
    <Show when={tried() === field}>
      <Failed reason={saving.failed()} />
    </Show>
  );
  const has = (f: Field) => props.fields.includes(f);
  const text = (field: "name" | "handle" | "pronouns", label: string, held: () => string, hint?: string) => (
    <label class="identity-field" data-field={field}>
      <span class="identity-label">{label}</span>
      <input value={held()} maxLength={field === "handle" ? 32 : 50} onChange={(e) => { const typed = e.currentTarget.value; set(field, field === "handle" ? typed.toLowerCase().replace(/[^a-z0-9._]/g, "") : typed.trim(), e.currentTarget, held); }} />
      {hint !== undefined && <span class="identity-hint">{hint}</span>}
      {failed(field)}
    </label>
  );
  return (
    <form class="identity-form" onSubmit={(e) => { e.preventDefault(); }}>
      <Show when={has("name")}>{text("name", "Display name", () => props.me.name)}</Show>
      <Show when={has("handle")}>{text("handle", "Username", () => props.me.handle, "Lowercase letters, numbers, dots and underscores.")}</Show>
      <Show when={has("pronouns")}>{text("pronouns", "Pronouns", () => props.me.pronouns)}</Show>
      <Show when={has("about")}>
        <label class="identity-field" data-field="bio">
          <span class="identity-label">Bio</span>
          <textarea rows={3} maxLength={190} value={props.me.about} onChange={(e) => { set("about", e.currentTarget.value, e.currentTarget, () => props.me.about); }} />
          {failed("about")}
        </label>
      </Show>
      <Show when={has("banner")}>
        <fieldset class="identity-field identity-colours" data-field="banner">
          <legend class="identity-label">Banner color</legend>
          <For each={COLORS}>
            {(c) => (
              <label class="identity-colour" style={{ "--swatch": c }}>
                <input type="radio" name="banner" checked={props.me.chosenColor === c} onChange={() => { choose(c); }} aria-label={c} />
              </label>
            )}
          </For>
          {failed("banner")}
        </fieldset>
      </Show>
      <p class="identity-status" role="status">
        {saved() === null ? "" : "Saved"}
      </p>
    </form>
  );
}

export const PROFILE_PICTURES = ["avatar", "banner"] as const;
export type ProfilePicture = (typeof PROFILE_PICTURES)[number];

export interface ProfilePicturesProps {
  me: Profile;
  /** Which can be changed here, and which of those can be taken away. */
  pictures: readonly ProfilePicture[];
  removable: readonly ProfilePicture[];
  /** Whether one that's chosen is cropped to its shape first. */
  crop: boolean;
  size: number;
  change: (use: ProfilePicture) => { save: PictureProps["save"]; remove: () => Promise<Answered> };
  icon: (meaning: string, label?: string) => JSX.Element;
}

/** One's own banner and picture as a profile shows them, each with the control that changes it. */
export function ProfilePictures(props: ProfilePicturesProps) {
  const chooser = (use: ProfilePicture, picture: () => JSX.Element) => {
    if (!props.pictures.includes(use)) return picture();
    const change = props.change(use);
    const removable = () => props.removable.includes(use) && props.me[use] !== null;
    return (
      <PictureChooser label={`Change ${use}`} prop={use === "banner" ? "bannerImage" : use} aspect={props.crop ? (use === "banner" ? 3 : 1) : null} round={use === "avatar"} save={change.save} remove={removable() ? change.remove : null} icon={props.icon}>
        {picture()}
      </PictureChooser>
    );
  };
  return (
    <div class="profile-pictures">
      {chooser("banner", () => <Banner class="profile-banner" colour={props.me.bannerColor} src={props.me.banner} />)}
      <div class="profile-head">{chooser("avatar", () => <Avatar id={props.me.id} name={props.me.name} size={props.size} src={props.me.avatar} />)}</div>
    </div>
  );
}
