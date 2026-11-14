/** A person's full profile over everything: banner, picture, names, and tabs for about, the servers and friends the viewer shares with them. */
import type { JSX } from "preact";
import { useState } from "preact/hooks";
import { beingsIn, titleOf, type Thing } from "../../things.ts";
import { Avatar, handle, Show } from "../../common.tsx";
import { bannerColour, identityOf } from "../identity.tsx";
import { useRead } from "../read.ts";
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
}

export function personModal(_o: unknown, n: PersonModalNeeds) {
  return { draw: () => <Full n={n} /> };
}

function Full(props: { n: PersonModalNeeds }) {
  const { n } = props;
  const id = n.open();
  const t = useRead(n.changes, n.thing, id === null ? null : [id, 0]);
  const servers = useRead(n.changes, n.held, id === null ? null : ["place.server", 0]);
  const chats = useRead(n.changes, n.held, id === null ? null : ["place.chat", 0]);
  const [tab, setTab] = useState<"about" | "servers" | "friends">("about");
  if (id === null) return null;
  const me = n.me();
  const sharing = (list: Thing[]) => list.filter((s) => s.held && beingsIn(s).some((b) => b.id === id));
  const mutualServers = servers.state === "ready" ? sharing(servers.value) : [];
  const friends = new Map<string, string>();
  if (chats.state === "ready") for (const c of sharing(chats.value)) for (const b of beingsIn(c)) if (b.id !== me && b.id !== id && !b.name.includes("(not here)")) friends.set(b.id, b.name);
  return (
    <Modal label="Profile" class="person-modal" onClose={n.close}>
      <Show load={t}>
        {(being) => {
          const p = identityOf(being);
          if (p === null) return <p class="closed">This isn't a person.</p>;
          return (
            <>
              <div class="person-banner" style={{ "--banner": bannerColour(p) }} />
              <div class="person-head">
                <Avatar id={p.id} name={p.name} size={120} />
              </div>
              <div class="person-body">
                <h2 class="person-name">{p.name}</h2>
                <p class="person-handle">
                  {handle({ id: p.id, handle: p.handle })}
                  {p.pronouns !== "" && <span class="person-pronouns"> • {p.pronouns}</span>}
                </p>
                <div class="person-tabs" role="tablist" aria-label="Profile">
                  {(
                    [
                      ["about", "About me"],
                      ["servers", `Mutual servers — ${String(mutualServers.length)}`],
                      ["friends", `Mutual friends — ${String(friends.size)}`],
                    ] as const
                  ).map(([k, label]) => (
                    <button key={k} type="button" role="tab" data-tab={k} aria-selected={tab === k} onClick={() => { setTab(k); }}>
                      {label}
                    </button>
                  ))}
                </div>
                <div class="person-tabpanel" role="tabpanel">
                  {tab === "about" && (
                    <>
                      <p>{p.bio === "" ? "No bio yet." : p.bio}</p>
                      {p.since > 0 && <p class="person-since">Member since {new Date(p.since).toLocaleDateString([], { year: "numeric", month: "short", day: "numeric" })}</p>}
                    </>
                  )}
                  {tab === "servers" && (
                    <ul class="person-list">
                      {mutualServers.map((s) => (
                        <li key={s.id}>
                          <a class="person-list-item" href={n.linkToSpace(s.id)} onClick={n.close}>
                            <Avatar id={s.id} name={titleOf(s)} size={40} />
                            {titleOf(s)}
                          </a>
                        </li>
                      ))}
                      {mutualServers.length === 0 && <li class="empty">No servers in common.</li>}
                    </ul>
                  )}
                  {tab === "friends" && (
                    <ul class="person-list">
                      {[...friends].map(([fid, name]) => (
                        <li key={fid} class="person-list-item">
                          <Avatar id={fid} name={name} size={40} />
                          {name}
                        </li>
                      ))}
                      {friends.size === 0 && <li class="empty">No friends in common.</li>}
                    </ul>
                  )}
                </div>
              </div>
              <button type="button" class="close" aria-label="Close" onClick={n.close}>
                {n.icon("close")}
              </button>
            </>
          );
        }}
      </Show>
    </Modal>
  );
}
