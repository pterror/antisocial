/** People the viewer knows of and doesn't follow yet, each with a Follow button. */
import { createMemo, For, Show, type JSX } from "solid-js";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { Avatar, handle } from "../../common.tsx";
import type { Picture } from "../../../src/kinds.ts";
import { Failed, useFailure } from "../../failure.tsx";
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
  thing: (id: string, depth: number) => Promise<Thing>;
  held: (kind: string, depth: number) => Promise<Thing[]>;
  act: (action: Action) => Promise<Outcome>;
  me: () => string;
  follows: () => string | null;
  person: (id: string) => string | null;
  /** Where a person's picture is served as this space shows them, or null for none. */
  avatarOf: (who: { id: string; avatar?: Picture }) => string | null;
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function whoToFollow(o: WhoToFollowOptions, n: WhoToFollowNeeds) {
  return { draw: () => <Who o={o} n={n} /> };
}

function Who(props: { o: WhoToFollowOptions; n: WhoToFollowNeeds }) {
  const { o, n } = props;
  const beings = createRead(n.changes, n.held, () => ["being", 0]);
  const mine = createRead(n.changes, n.thing, () => {
    const f = n.follows();
    return f === null ? null : [f, 2];
  });
  const following = useFailure();
  const follow = async (into: string, posts: string) => {
    const out = await n.act({ do: "relate", scope: into, rel: "follows", to: posts });
    return out.ok ? n.act({ do: "fetch", scope: posts }) : out;
  };
  const postsOf = (b: Thing) => (b.typed?.kind === "being" ? b.typed.posts : null);
  /** Those to suggest, or null until what they're chosen from has loaded. */
  const people = createMemo(() => {
    const all = readyValue(beings());
    const m = readyValue(mine());
    if (all === null || m === null || n.follows() === null) return null;
    const followed = new Set((m.relations ?? []).filter((r) => r.rel === "follows").map((r) => r.to.id));
    return all
      .filter((b) => {
        const posts = postsOf(b);
        return identityOf(b) !== null && b.id !== n.me() && posts !== null && !followed.has(posts);
      })
      .slice(0, o.count);
  });
  return (
    <Show when={people()}>
      {(list) => (
        <Show when={list().length > 0} fallback={<Failed reason={following.failed()} />}>
          <section class="who-to-follow card" aria-label={o.label}>
            <h2 class="card-title">{o.label}</h2>
            <ul>
              <For each={list()}>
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
                      <button
                        type="button"
                        class="follow"
                        onClick={() => {
                          const into = n.follows();
                          const posts = postsOf(b);
                          if (into !== null && posts !== null) void following.attempt(follow(into, posts));
                        }}
                      >
                        Follow
                      </button>
                    </li>
                  );
                }}
              </For>
            </ul>
            <Failed reason={following.failed()} />
          </section>
        </Show>
      )}
    </Show>
  );
}
