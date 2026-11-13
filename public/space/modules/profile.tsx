/** A being as a profile: name, handle, bio, follow. */
import type { Action, Outcome } from "../../../src/actions.ts";
import type { Thing } from "../../things.ts";
import { useRead } from "../read.ts";
import { Avatar, handle } from "../../common.tsx";

/** A profile shows the being's own posts. */
export const profileTarget = (_o: unknown, at: { space: Thing }): string | null => (at.space.typed?.kind === "being" ? at.space.typed.posts : null);

export interface ProfileNeeds {
  /** Tells when answers already given may be out of date. */
  changes: (listener: () => void) => () => void;
  /** A thing with what it contains, `depth` levels down. */
  thing: (id: string, depth: number) => Promise<Thing>;
  act: (action: Action) => Promise<Outcome>;
  /** The being the viewer acts as. */
  me: () => string;
  space: () => Thing;
  /** The viewer's follows container, if they have one. */
  follows: () => string | null;
}

export function profile(_o: unknown, n: ProfileNeeds) {
  return { space: [{ region: "header" as const, draw: () => <Profile n={n} /> }] };
}

function Profile(props: { n: ProfileNeeds }) {
  const { n } = props;
  const b = n.space();
  if (b.typed?.kind !== "being") return null;
  const typed = b.typed;
  const follows = n.follows();
  return (
    <header class="profile">
      <div class="profile-banner" />
      <Avatar id={b.id} name={typed.name} size={88} />
      <h1 class="profile-name">{typed.name}</h1>
      <p class="profile-handle">{handle({ id: b.id, handle: typed.handle })}</p>
      {typed.bio !== "" && <p class="profile-bio">{typed.bio}</p>}
      {(b.linkedTo ?? []).length > 0 && <p class="profile-linked">You can see this is also {(b.linkedTo ?? []).map((l) => l.name).join(", ")}.</p>}
      {b.id !== n.me() && typed.posts !== null && follows !== null && <Follow n={n} follows={follows} posts={typed.posts} />}
    </header>
  );
}

function Follow(props: { n: ProfileNeeds; follows: string; posts: string }) {
  const { n } = props;
  const f = useRead(n.changes, n.thing, [props.follows, 2]);
  const following = f.state === "ready" && (f.value.relations ?? []).some((r) => r.rel === "follows" && r.to.id === props.posts);
  return (
    <button
      type="button"
      class="profile-follow"
      aria-pressed={following}
      onClick={() => void n.act({ do: following ? "unrelate" : "relate", scope: props.follows, rel: "follows", to: props.posts }).then(() => (following ? undefined : n.act({ do: "fetch", scope: props.posts })))}
    >
      {following ? "Following" : "Follow"}
    </button>
  );
}
