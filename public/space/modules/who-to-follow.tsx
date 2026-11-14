/**
 * People the viewer knows of and doesn't follow yet, each with the site's follow button. Those
 * suggested when the list was first drawn stay in it once followed, their button saying so.
 */
import { createMemo, For, Show, type JSX } from "solid-js";
import type { Thing } from "../../things.ts";
import { Avatar, handle } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { opt, options, type Obj } from "../options.ts";
import { identityOf } from "../identity.tsx";
import { createRead, readyValue } from "../read.ts";

export interface WhoToFollowOptions {
  label: string;
  /** At most this many. */
  count: number;
}

export const whoToFollowOptions = options({
  label: opt.text("Who to follow"),
  count: opt.int(3),
});

export const decodeWhoToFollow = (o: Obj): WhoToFollowOptions => whoToFollowOptions.decode(o);

export interface WhoToFollowNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  held: (kind: string, depth: number) => Promise<Thing[]>;
  me: () => string;
  /** Whom the viewer follows; null until known. */
  followed: () => readonly string[] | null;
  /** The site's button following a person. */
  follow: (who: { id: string; name: string }) => JSX.Element;
  person: (id: string) => string | null;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
}

export function whoToFollow(o: WhoToFollowOptions, n: WhoToFollowNeeds) {
  return { draw: () => <Who o={o} n={n} /> };
}

function Who(props: { o: WhoToFollowOptions; n: WhoToFollowNeeds }) {
  const { o, n } = props;
  const beings = createRead(n.changes, n.held, () => ["being", 0]);
  /** Those to suggest, chosen once both who there is and whom the viewer follows are known. */
  const people = createMemo<Thing[] | null>((was) => {
    if (was !== null) return was;
    const all = readyValue(beings());
    const followed = n.followed();
    if (all === null || followed === null) return null;
    return all.filter((b) => identityOf(b) !== null && b.id !== n.me() && !followed.includes(b.id)).slice(0, o.count);
  }, null);
  return (
    <Show when={(people() ?? []).length > 0}>
      <section class="who-to-follow card" aria-label={o.label}>
        <h2 class="card-title">{o.label}</h2>
        <ul>
          <For each={people()}>
            {(b) => {
              const p = () => identityOf(b);
              return (
                <li class="who-to-follow-person">
                  <a class="who-to-follow-who" href={n.person(b.id) ?? undefined}>
                    <Avatar id={b.id} name={p()?.name ?? ""} size={40} src={n.avatarOf(p() ?? { id: b.id })} />
                    <span class="who-to-follow-names">
                      <span class="who-to-follow-name">{p()?.name}</span>
                      <span class="who-to-follow-handle">{handle({ id: b.id, handle: p()?.handle ?? null })}</span>
                    </span>
                  </a>
                  {n.follow({ id: b.id, name: p()?.name ?? "" })}
                </li>
              );
            }}
          </For>
        </ul>
      </section>
    </Show>
  );
}
