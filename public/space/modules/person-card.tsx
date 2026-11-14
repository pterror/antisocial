/**
 * A person shown beside where they were opened, the way a chat client shows a name you click: banner,
 * picture, names, pronouns, about, their roles here, a message box, and the way to the full profile.
 */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { say } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { beingsIn, type Thing } from "../../things.ts";
import { Avatar, handle, Show } from "../../common.tsx";
import { bannerColour, identityOf } from "../identity.tsx";
import { useRead } from "../read.ts";
import { Popout, type From } from "../surface.tsx";
import { Failed, useFailure } from "../../failure.tsx";

export interface PersonCardNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  /** Every held thing of a kind. */
  held: (kind: string, depth: number) => Promise<Thing[]>;
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
  space: () => Thing;
  /** The person this card is open for, and where it opened from. */
  open: () => { id: string; from: From | null } | null;
  close: () => void;
  full: (id: string) => void;
  /** Opens a conversation. */
  goTo: (chat: string) => void;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function personCard(_o: unknown, n: PersonCardNeeds) {
  return { draw: () => <Card n={n} /> };
}

const ROLE_NAMES: Readonly<Record<string, string>> = { admin: "Admin", mod: "Moderator" };

function Card(props: { n: PersonCardNeeds }) {
  const { n } = props;
  const open = n.open();
  const t = useRead(n.changes, n.thing, open === null ? null : [open.id, 0]);
  if (open === null) return null;
  return (
    <Popout from={open.from} label="Profile" class="person-card" onClose={n.close}>
      <Show load={t}>
        {(being) => {
          const p = identityOf(being);
          if (p === null) return <p class="closed">This isn't a person.</p>;
          const roles = beingsIn(n.space()).find((h) => h.id === p.id)?.roles.filter((r) => r in ROLE_NAMES) ?? [];
          return (
            <>
              <div class="person-banner" style={{ "--banner": bannerColour(p) }} />
              <div class="person-head">
                <Avatar id={p.id} name={p.name} size={80} />
              </div>
              <div class="person-body">
                <h2 class="person-name">{p.name}</h2>
                <p class="person-handle">
                  {handle({ id: p.id, handle: p.handle })}
                  {p.pronouns !== "" && <span class="person-pronouns"> • {p.pronouns}</span>}
                </p>
                {p.bio !== "" && (
                  <section class="person-section">
                    <h3>About me</h3>
                    <p>{p.bio}</p>
                  </section>
                )}
                {p.since > 0 && (
                  <section class="person-section">
                    <h3>Member since</h3>
                    <p>{new Date(p.since).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" })}</p>
                  </section>
                )}
                {roles.length > 0 && (
                  <section class="person-section">
                    <h3>Roles</h3>
                    <ul class="person-roles">
                      {roles.map((r) => (
                        <li key={r} class="person-role" data-role={r}>
                          {ROLE_NAMES[r]}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {p.id !== n.me() && <MessageBox n={n} to={p.id} name={p.handle ?? p.name} />}
                <button type="button" class="person-full" onClick={() => { n.full(p.id); }}>
                  View full profile
                </button>
              </div>
            </>
          );
        }}
      </Show>
    </Popout>
  );
}

/** Writing to someone from their card goes to the conversation the viewer has with them alone, where there is one. */
function MessageBox(props: { n: PersonCardNeeds; to: string; name: string }) {
  const { n } = props;
  const chats = useRead(n.changes, n.held, ["place.chat", 2]);
  const [text, setText] = useState("");
  const sending = useFailure();
  if (chats.state !== "ready") return null;
  const me = n.me();
  const dm = chats.value.find((c) => {
    const people = beingsIn(c).map((b) => b.id);
    return people.length === 2 && people.includes(me) && people.includes(props.to);
  });
  if (dm === undefined) return null;
  return (
    <>
      <input
        class="person-message"
        placeholder={`Message @${props.name}`}
        aria-label={`Message @${props.name}`}
        value={text}
        onInput={(e) => { setText(e.currentTarget.value); }}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || text.trim() === "") return;
          void sending.attempt(n.act(say(dm.id, text.trim(), { openTo: dm.id }))).then((o) => {
            if (!o.ok) return;
            setText("");
            n.close();
            n.goTo(dm.id);
          });
        }}
      />
      <Failed reason={sending.failed} />
    </>
  );
}
