/** A person's full profile over everything: banner, picture, names, and tabs for about, and the servers and friends the viewer shares with them. */
import { createSignal, For, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar, Banner, Ready } from "../../public/common.tsx";
import type { Loaded } from "../../public/space/read.ts";
import { Modal } from "../../public/space/surface.tsx";
import type { Profile } from "../parts/profiles.ts";
import type { Shown } from "../people.ts";
import { day, Handle } from "./person-card.tsx";

export interface PersonModalNeeds {
  open: () => Key | null;
  close: () => void;
  /** What's read about somebody while their profile is open. */
  about: (id: Key) => { profile: () => Loaded<Profile | null>; since: () => number | null };
  /** Somebody or a place, by name and picture. */
  person: (id: Key) => Shown;
  space: (id: Key) => Shown;
  linkToSpace: (id: Key) => string;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function personModal(n: PersonModalNeeds) {
  return { draw: () => <Show when={n.open()} keyed>{(id) => <Full n={n} id={id} />}</Show> };
}

const TABS = ["about", "servers", "friends"] as const;
type Tab = (typeof TABS)[number];

function Full(props: { n: PersonModalNeeds; id: Key }) {
  const { n } = props;
  const about = n.about(props.id);
  const [tab, setTab] = createSignal<Tab>("about");
  const label = (k: Tab, p: Profile) => (k === "about" ? "About me" : k === "servers" ? `Mutual servers — ${String(p.bothIn.length)}` : `Mutual friends — ${String(p.bothKnow.length)}`);
  return (
    <Modal label="Profile" class="person-modal" onClose={n.close}>
      <Ready load={about.profile()}>
        {(profile) => (
          <Show when={profile} fallback={<p class="closed">There's nobody here.</p>}>
            {(p) => (
              <>
                <Banner class="person-banner" colour={p().bannerColor} src={p().banner} />
                <div class="person-head">
                  <Avatar id={p().id} name={p().name} size={120} src={p().avatar} />
                </div>
                <div class="person-body">
                  <h2 class="person-name">{p().name}</h2>
                  <Handle of={p()} />
                  <div class="person-tabs" role="tablist" aria-label="Profile">
                    <For each={TABS}>
                      {(k) => (
                        <button type="button" role="tab" data-tab={k} aria-selected={tab() === k} onClick={() => { setTab(k); }}>
                          {label(k, p())}
                        </button>
                      )}
                    </For>
                  </div>
                  <div class="person-tabpanel" role="tabpanel">
                    <Show when={tab() === "about"}>
                      <p>{p().about === "" ? "No bio yet." : p().about}</p>
                      <Show when={about.since()}>{(at) => <p class="person-since">Member since {day(at())}</p>}</Show>
                    </Show>
                    <Show when={tab() === "servers"}>
                      <ul class="person-list">
                        <For each={p().bothIn} fallback={<li class="empty">No servers in common.</li>}>
                          {(id) => (
                            <li>
                              <a class="person-list-item" href={n.linkToSpace(id)} onClick={() => { n.close(); }}>
                                <Avatar id={id} name={n.space(id).name} size={40} src={n.space(id).picture} />
                                {n.space(id).name}
                              </a>
                            </li>
                          )}
                        </For>
                      </ul>
                    </Show>
                    <Show when={tab() === "friends"}>
                      <ul class="person-list">
                        <For each={p().bothKnow} fallback={<li class="empty">No friends in common.</li>}>
                          {(id) => (
                            <li class="person-list-item">
                              <Avatar id={id} name={n.person(id).name} size={40} src={n.person(id).picture} />
                              {n.person(id).name}
                            </li>
                          )}
                        </For>
                      </ul>
                    </Show>
                  </div>
                </div>
              </>
            )}
          </Show>
        )}
      </Ready>
      <button type="button" class="close" aria-label="Close" onClick={() => { n.close(); }}>
        {n.icon("close")}
      </button>
    </Modal>
  );
}
