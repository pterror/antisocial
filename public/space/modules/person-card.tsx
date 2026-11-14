/**
 * A person shown beside where they were opened, the way a chat client shows a name you click: banner,
 * picture, names, pronouns, about, their roles here, a message box, and the way to the full profile.
 */
import { createSignal, For, Show, type JSX } from "solid-js";
import { say } from "../../../src/inputs.ts";
import type { Action, Outcome } from "../../../src/actions.ts";
import { beingsIn, type Thing } from "../../things.ts";
import { Avatar, Banner, handle, pictureUrl, Ready } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { bannerColour, identityOf } from "../identity.tsx";
import { createRead, readyValue } from "../read.ts";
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
  /** A person's status, where the composition shows them. */
  presence: ((id: string) => string) | null;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  /** Where a picture a view names is served. */
  picture: (p: Picture) => string;
}

export function personCard(_o: unknown, n: PersonCardNeeds) {
  return { draw: () => <Card n={n} /> };
}

const ROLE_NAMES: Readonly<Record<string, string>> = { admin: "Admin", mod: "Moderator" };

function Card(props: { n: PersonCardNeeds }) {
  const { n } = props;
  return (
    <Show when={n.open()} keyed>
      {(open) => <OpenCard n={n} id={open.id} from={open.from} />}
    </Show>
  );
}

function OpenCard(props: { n: PersonCardNeeds; id: string; from: From | null }) {
  const { n } = props;
  const t = createRead(n.changes, n.thing, () => [props.id, 0]);
  return (
    <Popout from={props.from} label="Profile" class="person-card" onClose={n.close}>
      <Ready load={t()}>
        {(being) => (
          <Show when={identityOf(being)} fallback={<p class="closed">This isn't a person.</p>}>
            {(p) => {
              const roles = () => beingsIn(n.space()).find((h) => h.id === p().id)?.roles.filter((r) => r in ROLE_NAMES) ?? [];
              return (
                <>
                  <Banner class="person-banner" colour={bannerColour(p())} src={pictureUrl(n.picture, p().bannerImage)} />
                  <div class="person-head">
                    <Avatar id={p().id} name={p().name} size={80} src={n.avatarOf(p())} presence={n.presence?.(p().id) ?? null} />
                  </div>
                  <div class="person-body">
                    <h2 class="person-name">{p().name}</h2>
                    <p class="person-handle">
                      {handle({ id: p().id, handle: p().handle })}
                      <Show when={p().pronouns !== ""}>
                        <span class="person-pronouns"> • {p().pronouns}</span>
                      </Show>
                    </p>
                    <Show when={p().bio !== ""}>
                      <section class="person-section">
                        <h3>About me</h3>
                        <p>{p().bio}</p>
                      </section>
                    </Show>
                    <Show when={p().since > 0}>
                      <section class="person-section">
                        <h3>Member since</h3>
                        <p>{new Date(p().since).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" })}</p>
                      </section>
                    </Show>
                    <Show when={roles().length > 0}>
                      <section class="person-section">
                        <h3>Roles</h3>
                        <ul class="person-roles">
                          <For each={roles()}>
                            {(r) => (
                              <li class="person-role" data-role={r}>
                                {ROLE_NAMES[r]}
                              </li>
                            )}
                          </For>
                        </ul>
                      </section>
                    </Show>
                    <Show when={p().id !== n.me()}>
                      <MessageBox n={n} to={p().id} name={p().handle ?? p().name} />
                    </Show>
                    <button type="button" class="person-full" onClick={() => { n.full(p().id); }}>
                      View full profile
                    </button>
                  </div>
                </>
              );
            }}
          </Show>
        )}
      </Ready>
    </Popout>
  );
}

/** Writing to someone from their card goes to the conversation the viewer has with them alone, where there is one. */
function MessageBox(props: { n: PersonCardNeeds; to: string; name: string }) {
  const { n } = props;
  const chats = createRead(n.changes, n.held, () => ["place.chat", 2]);
  const [text, setText] = createSignal("");
  const sending = useFailure();
  const dm = () => {
    const me = n.me();
    return (readyValue(chats()) ?? []).find((c) => {
      const people = beingsIn(c).map((b) => b.id);
      return people.length === 2 && people.includes(me) && people.includes(props.to);
    });
  };
  return (
    <Show when={dm()}>
      {(dm) => (
        <>
          <input
            class="person-message"
            placeholder={`Message @${props.name}`}
            aria-label={`Message @${props.name}`}
            value={text()}
            onInput={(e) => { setText(e.currentTarget.value); }}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || text().trim() === "") return;
              const to = dm().id;
              void sending.attempt(n.act(say(to, text().trim(), { openTo: to }))).then((o) => {
                if (!o.ok) return;
                setText("");
                n.close();
                n.goTo(to);
              });
            }}
          />
          <Failed reason={sending.failed()} />
        </>
      )}
    </Show>
  );
}
