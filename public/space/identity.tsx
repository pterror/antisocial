/**
 * A being's identity as every site draws and edits it: display name, handle, pronouns, bio and a
 * banner colour. A helper library for the modules that show or edit one; it holds no state of its own.
 */
import { createSignal, For, Show } from "solid-js";
import type { Action, Outcome } from "../../src/actions.ts";
import { hueOf } from "../common.tsx";
import type { Thing } from "../things.ts";
import { Failed, saveField, useFailure } from "../failure.tsx";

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

type Field = "name" | "handle" | "pronouns" | "bio" | "banner";

/** The form for editing one's own identity; each field is saved as the being's own prop when it's committed (on change, not per keystroke). */
export function IdentityForm(props: { me: Identity; act: (a: Action) => Promise<Outcome>; fields: readonly Field[] }) {
  const [saved, setSaved] = createSignal<string | null>(null);
  const [tried, setTried] = createSignal<string | null>(null);
  const saving = useFailure();
  const act = (prop: string, value: string) => () => props.act({ do: "set", scope: props.me.id, prop, value });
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
