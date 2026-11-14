/**
 * A being's identity as every site draws and edits it: display name, handle, pronouns, bio and a
 * banner colour. A helper library for the modules that show or edit one; it holds no state of its own.
 */
import { useState } from "preact/hooks";
import type { Action, Outcome } from "../../src/actions.ts";
import { hueOf } from "../common.tsx";
import type { Thing } from "../things.ts";
import { Failed, useFailure } from "../failure.tsx";

export interface Identity {
  id: string;
  name: string;
  handle: string | null;
  pronouns: string;
  bio: string;
  /** A CSS colour, or null for the colour derived from the being. */
  banner: string | null;
  /** When the being was made, ms since the epoch, if known. */
  since: number;
}

export function identityOf(t: Thing): Identity | null {
  if (t.typed?.kind !== "being") return null;
  const b = t.typed;
  return { id: t.id, name: b.name, handle: b.handle, pronouns: b.pronouns, bio: b.bio, banner: b.banner, since: t.at ?? 0 };
}

export const bannerColour = (p: { id: string; banner: string | null }) => p.banner ?? `hsl(${String(hueOf(p.id))} 45% 42%)`;

const COLOURS = ["#5865f2", "#e8590c", "#2f9e44", "#c2255c", "#1971c2", "#6741d9", "#495057", "#f08c00"];

/** The form for editing one's own identity; each field is saved as the being's own prop when it changes. */
export function IdentityForm(props: { me: Identity; act: (a: Action) => Promise<Outcome>; fields: readonly ("name" | "handle" | "pronouns" | "bio" | "banner")[] }) {
  const { me } = props;
  const [saved, setSaved] = useState<string | null>(null);
  const [tried, setTried] = useState<string | null>(null);
  const saving = useFailure();
  const set = (prop: string, value: string) => {
    setTried(prop);
    void saving.attempt(props.act({ do: "set", scope: me.id, prop, value })).then((o) => {
      setSaved(o.ok ? prop : null);
    });
  };
  const failed = (prop: string) => (tried === prop ? <Failed reason={saving.failed} /> : null);
  const text = (prop: "name" | "handle" | "pronouns", label: string, value: string, hint?: string) => (
    <label class="identity-field" data-field={prop}>
      <span class="identity-label">{label}</span>
      <input value={value} maxLength={prop === "handle" ? 32 : 50} onChange={(e) => { set(prop, prop === "handle" ? e.currentTarget.value.toLowerCase().replace(/[^a-z0-9._]/g, "") : e.currentTarget.value); }} />
      {hint !== undefined && <span class="identity-hint">{hint}</span>}
      {failed(prop)}
    </label>
  );
  return (
    <form class="identity-form" onSubmit={(e) => { e.preventDefault(); }}>
      {props.fields.includes("name") && text("name", "Display name", me.name)}
      {props.fields.includes("handle") && text("handle", "Username", me.handle ?? "", "Lowercase letters, numbers, dots and underscores.")}
      {props.fields.includes("pronouns") && text("pronouns", "Pronouns", me.pronouns)}
      {props.fields.includes("bio") && (
        <label class="identity-field" data-field="bio">
          <span class="identity-label">Bio</span>
          <textarea rows={3} maxLength={190} value={me.bio} onChange={(e) => { set("bio", e.currentTarget.value); }} />
          {failed("bio")}
        </label>
      )}
      {props.fields.includes("banner") && (
        <fieldset class="identity-field identity-colours" data-field="banner">
          <legend class="identity-label">Banner colour</legend>
          {COLOURS.map((c) => (
            <label key={c} class="identity-colour" style={{ "--swatch": c }}>
              <input type="radio" name="banner" checked={me.banner === c} onChange={() => { set("banner", c); }} aria-label={c} />
            </label>
          ))}
          {failed("banner")}
        </fieldset>
      )}
      <p class="identity-status" role="status">
        {saved === null ? "" : "Saved"}
      </p>
    </form>
  );
}
