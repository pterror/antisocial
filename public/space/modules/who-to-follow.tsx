/** People the viewer knows of and doesn't follow yet, each with a Follow button. */
import type { JSX } from "preact";
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { Avatar, handle } from "../../common.tsx";
import { Failed, useFailure } from "../../failure.tsx";
import { opt, options, type Obj } from "../options.ts";
import { identityOf } from "../identity.tsx";
import { useRead } from "../read.ts";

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
  icon: (meaning: string, label?: string) => JSX.Element;
}

export function whoToFollow(o: WhoToFollowOptions, n: WhoToFollowNeeds) {
  return { draw: () => <Who o={o} n={n} /> };
}

function Who(props: { o: WhoToFollowOptions; n: WhoToFollowNeeds }) {
  const { o, n } = props;
  const follows = n.follows();
  const beings = useRead(n.changes, n.held, ["being", 0]);
  const mine = useRead(n.changes, n.thing, follows === null ? null : [follows, 2]);
  const following = useFailure();
  const follow = async (into: string, posts: string) => {
    const out = await n.act({ do: "relate", scope: into, rel: "follows", to: posts });
    return out.ok ? n.act({ do: "fetch", scope: posts }) : out;
  };
  if (beings.state !== "ready" || follows === null || mine.state !== "ready") return null;
  const followed = new Set((mine.value.relations ?? []).filter((r) => r.rel === "follows").map((r) => r.to.id));
  const people = beings.value
    .map((b) => ({ b, p: identityOf(b), posts: b.typed?.kind === "being" ? b.typed.posts : null }))
    .filter((x) => x.p !== null && x.b.id !== n.me() && x.posts !== null && !followed.has(x.posts))
    .slice(0, o.count);
  if (people.length === 0) return following.failed === null ? null : <Failed reason={following.failed} />;
  return (
    <section class="who-to-follow card" aria-label={o.label}>
      <h2 class="card-title">{o.label}</h2>
      <ul>
        {people.map(({ b, p, posts }) =>
          p === null || posts === null ? null : (
            <li key={b.id} class="who-to-follow-person">
              <a class="who-to-follow-who" href={n.person(b.id) ?? undefined}>
                <Avatar id={b.id} name={p.name} size={40} />
                <span class="who-to-follow-names">
                  <span class="who-to-follow-name">{p.name}</span>
                  <span class="who-to-follow-handle">{handle({ id: b.id, handle: p.handle })}</span>
                </span>
              </a>
              <button type="button" class="follow" onClick={() => void following.attempt(follow(follows, posts))}>
                Follow
              </button>
            </li>
          ),
        )}
      </ul>
      <Failed reason={following.failed} />
    </section>
  );
}
