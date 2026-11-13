/** A being as a profile: name, handle, bio, follow. */
import { act, useThing, type Session, type Thing } from "../../api.ts";
import { Avatar, handle } from "../../common.tsx";

/** A profile shows the being's own posts. */
export const profileTarget = (_o: unknown, at: { space: Thing }): string | null => (at.space.typed?.kind === "being" ? at.space.typed.posts : null);

export interface ProfileNeeds {
  s: Session;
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
      {b.id !== n.s.as && typed.posts !== null && follows !== null && <Follow s={n.s} follows={follows} posts={typed.posts} />}
    </header>
  );
}

function Follow(props: { s: Session; follows: string; posts: string }) {
  const f = useThing(props.s, props.follows, 2);
  const following = f.state === "ready" && (f.value.relations ?? []).some((r) => r.rel === "follows" && r.to.id === props.posts);
  const s = props.s;
  return (
    <button
      type="button"
      class="profile-follow"
      aria-pressed={following}
      onClick={() => void act(s, { do: following ? "unrelate" : "relate", scope: props.follows, rel: "follows", to: props.posts }).then(() => (following ? undefined : act(s, { do: "fetch", scope: props.posts })))}
    >
      {following ? "Following" : "Follow"}
    </button>
  );
}
