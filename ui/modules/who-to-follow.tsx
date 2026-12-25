/**
 * People the viewer may want to follow, each with the site's follow button. Those suggested when the
 * list was first drawn stay in it once followed, their button saying so.
 */
import { createResource, For, Show, type JSX } from "solid-js";
import type { Key } from "../../client/index.ts";
import { Avatar } from "../../public/common.tsx";
import { opt, options } from "../../public/space/options.ts";
import type { Shown } from "../people.ts";

export const whoToFollowOptions = options({
  label: opt.text("Who to follow"),
  /** At most this many. */
  count: opt.int(3),
});

export type WhoToFollowOptions = ReturnType<typeof whoToFollowOptions.decode>;

export interface WhoToFollowNeeds {
  /** People the viewer doesn't follow, the likeliest first. */
  suggest: (count: number) => Promise<readonly Key[]>;
  who: (id: Key) => Shown;
  /** With its sign; empty while it isn't known. */
  handle: (id: Key) => string;
  /** The site's button following a person. */
  follow: (who: Key) => JSX.Element;
  person: (id: Key) => string | null;
}

export function whoToFollow(o: WhoToFollowOptions, n: WhoToFollowNeeds) {
  return { draw: () => <Who o={o} n={n} /> };
}

function Who(props: { o: WhoToFollowOptions; n: WhoToFollowNeeds }) {
  const { o, n } = props;
  const [people] = createResource(() => n.suggest(o.count));
  return (
    <Show when={(people() ?? []).length > 0}>
      <section class="who-to-follow card" aria-label={o.label}>
        <h2 class="card-title">{o.label}</h2>
        <ul>
          <For each={people()}>
            {(id) => (
              <li class="who-to-follow-person">
                <a class="who-to-follow-who" href={n.person(id) ?? undefined}>
                  <Avatar id={id} name={n.who(id).name} size={40} src={n.who(id).picture} />
                  <span class="who-to-follow-names">
                    <span class="who-to-follow-name">{n.who(id).name}</span>
                    <span class="who-to-follow-handle">{n.handle(id)}</span>
                  </span>
                </a>
                {n.follow(id)}
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}
