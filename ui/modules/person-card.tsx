/**
 * A person shown beside where they were opened, the way a chat client shows a name you click: banner,
 * picture, names, pronouns, about, their roles here, a message box, and the way to the full profile.
 */
import { createSignal, For, Show } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar, Banner, Ready } from "../../public/common.tsx";
import { Failed, useFailure, type Answered } from "../../public/failure.tsx";
import type { Loaded } from "../../public/space/read.ts";
import { Popout, type From } from "../../public/space/surface.tsx";
import type { Profile } from "../parts/profiles.ts";

export interface PersonCardNeeds {
  /** Whom the card is open for, and where it opened from. */
  open: () => { id: Key; from: From | null } | null;
  close: () => void;
  /** What's read about somebody while their card is open. */
  about: (id: Key) => {
    profile: () => Loaded<Profile | null>;
    /** When they came, in ms; null while that's not known. */
    since: () => number | null;
    /** What they have in the space, highest first. */
    roles: () => readonly { id: Key; name: string; color: string | null }[];
    /** Whether the viewer may start a conversation with them. */
    mayWrite: () => boolean;
  };
  me: () => Key;
  presence: ((id: Key) => string) | null;
  /** Opens the full profile, where the composition has one. */
  full: ((id: Key) => void) | null;
  /** Says something in the conversation between the two, and goes there. */
  write: (to: Key, text: string) => Promise<Answered>;
}

export const day = (at: number): string => new Date(at).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" });

/** The line under a name: the handle and pronouns, those there are. */
export function Handle(props: { of: Profile }) {
  return (
    <p class="person-handle">
      {props.of.handle === "" ? "" : `@${props.of.handle}`}
      <Show when={props.of.pronouns !== ""}>
        <span class="person-pronouns">{props.of.handle === "" ? "" : " • "}{props.of.pronouns}</span>
      </Show>
    </p>
  );
}

export function personCard(n: PersonCardNeeds) {
  return { draw: () => <Show when={n.open()} keyed>{(open) => <Card n={n} id={open.id} from={open.from} />}</Show> };
}

function Card(props: { n: PersonCardNeeds; id: Key; from: From | null }) {
  const { n } = props;
  const about = n.about(props.id);
  return (
    <Popout from={props.from} label="Profile" class="person-card" onClose={n.close}>
      <Ready load={about.profile()}>
        {(profile) => (
          <Show when={profile} fallback={<p class="closed">There's nobody here.</p>}>
            {(p) => (
              <>
                <Banner class="person-banner" colour={p().bannerColor} src={p().banner} />
                <div class="person-head">
                  <Avatar id={p().id} name={p().name} size={80} src={p().avatar} presence={n.presence?.(p().id) ?? null} />
                </div>
                <div class="person-body">
                  <h2 class="person-name">{p().name}</h2>
                  <Handle of={p()} />
                  <Show when={p().about !== ""}>
                    <section class="person-section">
                      <h3>About me</h3>
                      <p>{p().about}</p>
                    </section>
                  </Show>
                  <Show when={about.since()}>
                    {(at) => (
                      <section class="person-section">
                        <h3>Member since</h3>
                        <p>{day(at())}</p>
                      </section>
                    )}
                  </Show>
                  <Show when={about.roles().length > 0}>
                    <section class="person-section">
                      <h3>Roles</h3>
                      <ul class="person-roles">
                        <For each={about.roles()}>{(r) => <li class="person-role" data-role={r.id} style={{ "--role-colour": r.color ?? undefined }}>{r.name}</li>}</For>
                      </ul>
                    </section>
                  </Show>
                  <Show when={p().id !== n.me() && about.mayWrite()}>
                    <MessageBox n={n} to={p().id} name={p().handle === "" ? p().name : p().handle} />
                  </Show>
                  <Show when={n.full}>
                    {(full) => (
                      <button type="button" class="person-full" onClick={() => { full()(p().id); }}>
                        View full profile
                      </button>
                    )}
                  </Show>
                </div>
              </>
            )}
          </Show>
        )}
      </Ready>
    </Popout>
  );
}

function MessageBox(props: { n: PersonCardNeeds; to: Key; name: string }) {
  const { n } = props;
  const [text, setText] = createSignal("");
  const sending = useFailure();
  return (
    <>
      <input
        class="person-message"
        placeholder={`Message @${props.name}`}
        aria-label={`Message @${props.name}`}
        value={text()}
        onInput={(e) => { setText(e.currentTarget.value); }}
        onKeyDown={(e) => {
          const said = text().trim();
          if (e.key !== "Enter" || e.isComposing || said === "") return;
          setText("");
          void sending.attempt(n.write(props.to, said)).then((o) => { if (!o.ok) setText(said); });
        }}
      />
      <Failed reason={sending.failed()} />
    </>
  );
}
