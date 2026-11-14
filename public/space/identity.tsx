/**
 * How a being is shown, as every site draws and edits it: the display name, handle, pronouns, bio and
 * banner colour of the profile it presents (a thing of its own, src/kinds.ts `profile`). A helper
 * library for the modules that show or edit one; it holds no state of its own.
 */
import { createSignal, For, Show } from "solid-js";
import type { Action, Outcome } from "../../src/actions.ts";
import { presentProfile, profile } from "../../src/inputs.ts";
import { Avatar, Banner, hueOf } from "../common.tsx";
import { PictureChooser, type PictureNeeds } from "./picture.tsx";
import type { Thing } from "../things.ts";
import type { Picture, ProfilePicture } from "../../src/kinds.ts";
import { createRead, readyValue } from "./read.ts";
import { Failed, saveField, useFailure } from "../failure.tsx";

export interface Identity {
  /** The being shown. */
  id: string;
  /** The profile its fields come from, or null where it presents none yet. */
  profile: string | null;
  name: string;
  handle: string | null;
  pronouns: string;
  bio: string;
  /** A CSS colour, or null for the colour derived from the being. */
  banner: string | null;
  /** When the being was made, ms since the epoch, if known. */
  since: number;
  avatar?: Picture;
  bannerImage?: Picture;
}

export function identityOf(t: Thing): Identity | null {
  if (t.typed?.kind !== "being") return null;
  const p = t.profile;
  const said = (v: string | undefined) => (v === undefined || v === "" ? null : v);
  return { id: t.id, profile: p?.id ?? null, name: said(p?.name) ?? t.typed.name, handle: said(p?.handle), pronouns: p?.pronouns ?? "", bio: p?.bio ?? "", banner: said(p?.banner), since: t.at ?? 0, ...(p?.avatar === undefined ? {} : { avatar: p.avatar }), ...(p?.bannerImage === undefined ? {} : { bannerImage: p.bannerImage }) };
}

/**
 * Sets a field of the profile a being presents everywhere, making that profile first (in the being,
 * where its readers read it) when there is none.
 */
export async function setProfileField(act: (a: Action) => Promise<Outcome>, me: Pick<Identity, "id" | "profile">, field: string, value: string): Promise<Outcome> {
  const p = await ensureProfile(act, me);
  return p.ok ? act({ do: "set", scope: p.scope, prop: field, value }) : p;
}

type Made = { ok: true; scope: string } | { ok: false; reason: string };
/** Profiles made here, by being, so pictures chosen before the view shows the new profile go to it and don't make another. */
const making = new Map<string, Promise<Made>>();

/** The profile a being presents everywhere, made first (in the being, where its readers read it) where there's none. */
export function ensureProfile(act: (a: Action) => Promise<Outcome>, me: Pick<Identity, "id" | "profile">): Promise<Made> {
  if (me.profile !== null) return Promise.resolve({ ok: true, scope: me.profile });
  const pending = making.get(me.id);
  if (pending !== undefined) return pending;
  const p = makeProfile(act, me.id).then((r) => {
    if (!r.ok) making.delete(me.id);
    return r;
  });
  making.set(me.id, p);
  return p;
}

async function makeProfile(act: (a: Action) => Promise<Outcome>, being: string): Promise<Made> {
  const made = await act(profile(being, being, {}));
  if (!made.ok) return made;
  if (made.made === undefined) return { ok: false, reason: "The node made no profile." };
  const presented = await act(presentProfile(being, made.made));
  return presented.ok ? { ok: true, scope: made.made } : presented;
}

export interface ProfilePicturesNeeds extends PictureNeeds {
  /** Where a picture a view names is served. */
  picture: (p: Picture) => string;
}

/**
 * One's own banner and avatar as a profile shows them, each with the control that changes it, as
 * Edit profile has them. `pictures`: which can be changed here; `removable`: which of those can be
 * removed; `crop`: whether a chosen picture is cropped to its shape first.
 */
export function ProfilePictures(props: { me: Identity; pictures: readonly ProfilePicture[]; removable: readonly ProfilePicture[]; crop: boolean; size: number; n: ProfilePicturesNeeds }) {
  const into = () => ensureProfile(props.n.act, props.me);
  const url = (p: Picture | undefined) => (p === undefined ? null : props.n.picture(p));
  const own = (prop: ProfilePicture) => props.removable.includes(prop) && props.me[prop]?.scope === props.me.profile;
  const banner = () => <Banner class="profile-banner" colour={bannerColour(props.me)} src={url(props.me.bannerImage)} />;
  const avatar = () => <Avatar id={props.me.id} name={props.me.name} size={props.size} src={url(props.me.avatar)} />;
  return (
    <div class="profile-pictures">
      <Show when={props.pictures.includes("bannerImage")} fallback={banner()}>
        <PictureChooser label="Change banner" prop="bannerImage" aspect={props.crop ? 3 : null} own={own("bannerImage")} into={into} n={props.n}>
          {banner()}
        </PictureChooser>
      </Show>
      <div class="profile-head">
        <Show when={props.pictures.includes("avatar")} fallback={avatar()}>
          <PictureChooser label="Change avatar" prop="avatar" aspect={props.crop ? 1 : null} round own={own("avatar")} into={into} n={props.n}>
            {avatar()}
          </PictureChooser>
        </Show>
      </div>
    </div>
  );
}

export const bannerColour = (p: { id: string; banner: string | null }) => p.banner ?? `hsl(${String(hueOf(p.id))} 45% 42%)`;

const COLOURS = ["#5865f2", "#e8590c", "#2f9e44", "#c2255c", "#1971c2", "#6741d9", "#495057", "#f08c00"];

type Field = "name" | "handle" | "pronouns" | "bio" | "banner";

/** The form for editing one's own profile; each field is saved when it's committed (on change, not per keystroke). */
export function IdentityForm(props: { me: Identity; act: (a: Action) => Promise<Outcome>; fields: readonly Field[] }) {
  const [saved, setSaved] = createSignal<string | null>(null);
  const [tried, setTried] = createSignal<string | null>(null);
  const saving = useFailure();
  const act = (prop: string, value: string) => () => setProfileField(props.act, props.me, prop, value);
  const done = (prop: string) => (ok: boolean) => {
    setSaved(ok ? prop : null);
  };
  /** A text field's committed value, put back to what's held if refused. */
  const set = (prop: string, value: string, field: HTMLInputElement | HTMLTextAreaElement, held: () => string) => {
    setTried(prop);
    void saveField(saving.attempt, act(prop, value), field, held).then(done(prop));
  };
  const choose = (prop: string, value: string) => {
    setTried(prop);
    void saving.attempt(act(prop, value)()).then((o) => { done(prop)(o.ok); });
  };
  const failed = (prop: string) => (
    <Show when={tried() === prop}>
      <Failed reason={saving.failed()} />
    </Show>
  );
  const has = (f: Field) => props.fields.includes(f);
  const text = (prop: "name" | "handle" | "pronouns", label: string, value: () => string, hint?: string) => (
    <label class="identity-field" data-field={prop}>
      <span class="identity-label">{label}</span>
      <input value={value()} maxLength={prop === "handle" ? 32 : 50} onChange={(e) => { set(prop, prop === "handle" ? e.currentTarget.value.toLowerCase().replace(/[^a-z0-9._]/g, "") : e.currentTarget.value, e.currentTarget, value); }} />
      {hint !== undefined && <span class="identity-hint">{hint}</span>}
      {failed(prop)}
    </label>
  );
  return (
    <form class="identity-form" onSubmit={(e) => { e.preventDefault(); }}>
      <Show when={has("name")}>{text("name", "Display name", () => props.me.name)}</Show>
      <Show when={has("handle")}>{text("handle", "Username", () => props.me.handle ?? "", "Lowercase letters, numbers, dots and underscores.")}</Show>
      <Show when={has("pronouns")}>{text("pronouns", "Pronouns", () => props.me.pronouns)}</Show>
      <Show when={has("bio")}>
        <label class="identity-field" data-field="bio">
          <span class="identity-label">Bio</span>
          <textarea rows={3} maxLength={190} value={props.me.bio} onChange={(e) => { set("bio", e.currentTarget.value, e.currentTarget, () => props.me.bio); }} />
          {failed("bio")}
        </label>
      </Show>
      <Show when={has("banner")}>
        <fieldset class="identity-field identity-colours" data-field="banner">
          <legend class="identity-label">Banner colour</legend>
          <For each={COLOURS}>
            {(c) => (
              <label class="identity-colour" style={{ "--swatch": c }}>
                <input type="radio" name="banner" checked={props.me.banner === c} onChange={() => { choose("banner", c); }} aria-label={c} />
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

export interface PresentersNeeds {
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  /** Things relating to `scope` by `rel`. */
  backlinks: (scope: string, rel: string, depth: number) => Promise<Thing[]>;
  /** The being a handle or name finds, if any. */
  findPerson: (text: string) => Promise<string | null>;
  act: (a: Action) => Promise<Outcome>;
}

/**
 * Who presents a profile besides its maker (a team's, a brand's, a shared persona's), and the profiles
 * others share with the viewer to present. Sharing is two halves: the profile names a presenter, and
 * that being then chooses to present it; either can take its half back.
 */
export function Presenters(props: { me: Identity; n: PresentersNeeds }) {
  const n = props.n;
  const profileThing = createRead(n.changes, n.thing, () => (props.me.profile === null ? null : [props.me.profile, 2]));
  const mine = createRead(n.changes, n.thing, () => [props.me.id, 2]);
  const offered = createRead(n.changes, n.backlinks, () => [props.me.id, "presenter", 2]);
  const presenting = () => new Set((readyValue(mine())?.relations ?? []).filter((r) => r.rel === "presents").map((r) => r.to.id));
  const others = () => (readyValue(profileThing())?.relations ?? []).filter((r) => r.rel === "presenter" && r.to.id !== props.me.id).map((r) => r.to);
  const shared = () => (readyValue(offered()) ?? []).filter((t) => t.kind === "profile" && t.id !== props.me.profile && t.typed?.kind === "profile" && t.typed.for === null);
  const sharing = useFailure();
  const [adding, setAdding] = createSignal("");
  const add = async () => {
    const profileId = props.me.profile;
    if (profileId === null) return { ok: false as const, reason: "Give your profile a name first, then share it." };
    const who = await n.findPerson(adding().trim());
    if (who === null) return { ok: false as const, reason: `Nobody here goes by ${adding().trim()}.` };
    const out = await n.act({ do: "relate", scope: profileId, rel: "presenter", to: who });
    if (out.ok) setAdding("");
    return out;
  };
  return (
    <section class="presenters">
      <h3>Presented by</h3>
      <p class="settings-note">Others you add can show themselves by this profile too, once they choose to.</p>
      <ul class="presenters-list">
        <li class="presenter" data-you="">You</li>
        <For each={others()}>
          {(o) => (
            <li class="presenter">
              <span class="presenter-name">{o.name}</span>
              <button type="button" onClick={() => { const p = props.me.profile; if (p !== null) void sharing.attempt(n.act({ do: "unrelate", scope: p, rel: "presenter", to: o.id })); }}>
                Remove
              </button>
            </li>
          )}
        </For>
      </ul>
      <form class="presenters-add" onSubmit={(e) => { e.preventDefault(); void sharing.attempt(add()); }}>
        <input value={adding()} placeholder="Their handle" aria-label="Add someone by their handle" onInput={(e) => setAdding(e.currentTarget.value)} />
        <button type="submit" disabled={adding().trim() === ""}>
          Add
        </button>
      </form>
      <Show when={shared().length > 0}>
        <h3>Shared with you</h3>
        <ul class="presenters-shared">
          <For each={shared()}>
            {(p) => (
              <li class="presenter" data-presenting={presenting().has(p.id) ? "" : undefined}>
                <span class="presenter-name">{p.typed?.kind === "profile" ? p.typed.fields.name : ""}</span>
                <span class="presenter-by">from {p.owner?.name}</span>
                <button type="button" aria-pressed={presenting().has(p.id)} onClick={() => { void sharing.attempt(n.act({ do: presenting().has(p.id) ? "unrelate" : "relate", scope: props.me.id, rel: "presents", to: p.id })); }}>
                  {presenting().has(p.id) ? "Stop presenting" : "Present it"}
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Failed reason={sharing.failed()} />
    </section>
  );
}
