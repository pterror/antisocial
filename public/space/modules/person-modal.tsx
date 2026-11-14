/** A person's full profile over everything: banner, picture, names, and tabs for about, the servers and friends the viewer shares with them. */
import { createMemo, createSignal, For, Show, type JSX } from "solid-js";
import { beingsIn, titleOf, type Thing } from "../../things.ts";
import { Avatar, Banner, handle, pictureUrl, Ready } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { bannerColour, identityOf } from "../identity.tsx";
import { createRead, readyValue } from "../read.ts";
import { Modal } from "../surface.tsx";

export interface PersonModalNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  thing: (id: string, depth: number) => Promise<Thing>;
  /** Every held thing of a kind. */
  held: (kind: string, depth: number) => Promise<Thing[]>;
  me: () => string;
  open: () => string | null;
  close: () => void;
  linkToSpace: (id: string) => string;
  icon: (meaning: string, label?: string) => JSX.Element;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  /** Where a picture a view names is served. */
  picture: (p: Picture) => string;
  /** Where the picture a place is shown by is served, or null for its initial. */
  pictureOf: (place: Thing) => string | null;
}

export function personModal(_o: unknown, n: PersonModalNeeds) {
  return { draw: () => <Full n={n} /> };
}

function Full(props: { n: PersonModalNeeds }) {
  const { n } = props;
  return (
    <Show when={n.open()} keyed>
      {(id) => <OpenFull n={n} id={id} />}
    </Show>
  );
}

const TABS = ["about", "servers", "friends"] as const;

function OpenFull(props: { n: PersonModalNeeds; id: string }) {
  const { n, id } = props;
  const t = createRead(n.changes, n.thing, () => [id, 0]);
  const servers = createRead(n.changes, n.held, () => ["place.server", 2]);
  const chats = createRead(n.changes, n.held, () => ["place.chat", 2]);
  const [tab, setTab] = createSignal<(typeof TABS)[number]>("about");
  const sharing = (list: Thing[]) => list.filter((s) => s.held && beingsIn(s).some((b) => b.id === id));
  const mutualServers = () => sharing(readyValue(servers()) ?? []);
  const friends = createMemo(() => {
    const out = new Map<string, { id: string; name: string; avatar?: Picture }>();
    const me = n.me();
    for (const c of sharing(readyValue(chats()) ?? [])) for (const b of beingsIn(c)) if (b.id !== me && b.id !== id && !b.name.includes("(not here)")) out.set(b.id, b);
    return out;
  });
  const label = (k: (typeof TABS)[number]) => (k === "about" ? "About me" : k === "servers" ? `Mutual servers — ${String(mutualServers().length)}` : `Mutual friends — ${String(friends().size)}`);
  return (
    <Modal label="Profile" class="person-modal" onClose={n.close}>
      <Ready load={t()}>
        {(being) => (
          <Show when={identityOf(being)} fallback={<p class="closed">This isn't a person.</p>}>
            {(p) => (
              <>
                <Banner class="person-banner" colour={bannerColour(p())} src={pictureUrl(n.picture, p().bannerImage)} />
                <div class="person-head">
                  <Avatar id={p().id} name={p().name} size={120} src={n.avatarOf(p())} />
                </div>
                <div class="person-body">
                  <h2 class="person-name">{p().name}</h2>
                  <p class="person-handle">
                    {handle({ id: p().id, handle: p().handle })}
                    <Show when={p().pronouns !== ""}>
                      <span class="person-pronouns"> • {p().pronouns}</span>
                    </Show>
                  </p>
                  <div class="person-tabs" role="tablist" aria-label="Profile">
                    <For each={TABS}>
                      {(k) => (
                        <button type="button" role="tab" data-tab={k} aria-selected={tab() === k} onClick={() => { setTab(k); }}>
                          {label(k)}
                        </button>
                      )}
                    </For>
                  </div>
                  <div class="person-tabpanel" role="tabpanel">
                    <Show when={tab() === "about"}>
                      <p>{p().bio === "" ? "No bio yet." : p().bio}</p>
                      <Show when={p().since > 0}>
                        <p class="person-since">Member since {new Date(p().since).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" })}</p>
                      </Show>
                    </Show>
                    <Show when={tab() === "servers"}>
                      <ul class="person-list">
                        <For each={mutualServers()}>
                          {(s) => (
                            <li>
                              <a class="person-list-item" href={n.linkToSpace(s.id)} onClick={() => { n.close(); }}>
                                <Avatar id={s.id} name={titleOf(s)} size={40} src={n.pictureOf(s)} />
                                {titleOf(s)}
                              </a>
                            </li>
                          )}
                        </For>
                        <Show when={mutualServers().length === 0}>
                          <li class="empty">No servers in common.</li>
                        </Show>
                      </ul>
                    </Show>
                    <Show when={tab() === "friends"}>
                      <ul class="person-list">
                        <For each={[...friends().values()]}>
                          {(f) => (
                            <li class="person-list-item">
                              <Avatar id={f.id} name={f.name} size={40} src={n.avatarOf(f)} />
                              {f.name}
                            </li>
                          )}
                        </For>
                        <Show when={friends().size === 0}>
                          <li class="empty">No friends in common.</li>
                        </Show>
                      </ul>
                    </Show>
                  </div>
                </div>
                <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
                  {n.icon("close")}
                </button>
              </>
            )}
          </Show>
        )}
      </Ready>
    </Modal>
  );
}
